// Mirrors Wave customers, estimates and invoices into the CRM (read-only):
// links Wave customers to contacts, adds missing ones, and sets each contact's
// pipeline stage.
import { db, tx, kvGet, kvSet } from './db.js';
import { gql } from './providers/wave.js';
import { loadWave, requireWave } from './config.js';
import { normalizePhone, normalizeEmail, upsertContact } from './crm.js';

const money = (m) => (m?.minorUnitValue != null ? Number(m.minorUnitValue) / 100 : Number(m?.value ?? 0)) || 0;

async function fetchAll(field, nodeFields) {
  const { businessId } = requireWave();
  const out = [];
  for (let page = 1; ; page++) {
    const data = await gql(`query($id: ID!, $page: Int!) { business(id: $id) {
      ${field}(page: $page, pageSize: 100) { pageInfo { currentPage totalPages } edges { node { ${nodeFields} } } }
    } }`, { id: businessId, page });
    const conn = data.business[field];
    out.push(...conn.edges.map((e) => e.node));
    if (page >= (conn.pageInfo.totalPages ?? 1)) break;
  }
  return out;
}

const DOC_FIELDS = `id status title subhead createdAt modifiedAt viewUrl lastSentAt lastViewedAt dueDate
  total { value minorUnitValue } amountDue { value minorUnitValue } amountPaid { value minorUnitValue }
  customer { id name } items { description quantity unitPrice }`;

const safe = (fn, v) => { try { return v ? fn(v) : null; } catch { return null; } };

function formatAddress(a) {
  if (!a) return '';
  return [a.addressLine1, a.addressLine2, a.city, a.province?.code ?? a.province?.name, a.postalCode].filter(Boolean).join(', ');
}

/** Finds the CRM contact for a Wave customer, or creates one. Never overwrites existing details. */
function linkCustomer(c, report) {
  const email = safe(normalizeEmail, c.email);
  const phones = [c.mobile, c.phone].map((p) => safe(normalizePhone, p)).filter(Boolean);
  const manual = kvGet('wave.manualLinks', {})[c.id];
  let contact = (manual && db.prepare('SELECT * FROM contacts WHERE id = ?').get(manual))
    ?? db.prepare('SELECT * FROM contacts WHERE wave_customer_id = ?').get(c.id)
    ?? (email && db.prepare('SELECT * FROM contacts WHERE email = ?').get(email))
    ?? phones.map((p) => db.prepare('SELECT * FROM contacts WHERE phone = ?').get(p)).find(Boolean);
  if (!contact) {
    // Exact full-name match, only if unambiguous.
    const name = (c.name ?? `${c.firstName ?? ''} ${c.lastName ?? ''}`).trim().toLowerCase();
    const byName = name.includes(' ')
      ? db.prepare(`SELECT * FROM contacts WHERE lower(trim(first_name || ' ' || last_name)) = ?`).all(name)
      : [];
    if (byName.length === 1) contact = byName[0];
  }

  const fill = {};
  if (contact) {
    if (!contact.email && email && !db.prepare('SELECT 1 FROM contacts WHERE email = ?').get(email)) fill.email = email;
    if (!contact.phone && phones[0] && !db.prepare('SELECT 1 FROM contacts WHERE phone = ?').get(phones[0])) fill.phone = phones[0];
    if (!contact.address && c.address) fill.address = formatAddress(c.address);
    const waveFirst = c.firstName || (c.name ?? '').split(/\s+/)[0] || '';
    const waveLast = c.lastName || (c.name ?? '').split(/\s+/).slice(1).join(' ').replace(/\(.*\)/, '').trim();
    if (!contact.first_name && !contact.last_name) {
      fill.first_name = waveFirst;
      fill.last_name = waveLast;
    } else if (!contact.last_name && waveLast && contact.first_name.toLowerCase() === waveFirst.toLowerCase()) {
      fill.last_name = waveLast; // we only knew the first name; Wave has both
    }
    upsertContact({ id: contact.id, ...fill, add_tags: ['wave'] });
    db.prepare('UPDATE contacts SET wave_customer_id = ? WHERE id = ?').run(c.id, contact.id);
    report.linked++;
    return contact.id;
  }
  if (!email && !phones.length) { report.skippedNoContactInfo.push(c.name); return null; }
  const [first, ...rest] = (c.name ?? '').split(/\s+/);
  const created = upsertContact({
    first_name: c.firstName || first || '',
    last_name: c.lastName || rest.join(' '),
    email: email ?? undefined,
    phone: phones[0] ?? undefined,
    address: formatAddress(c.address),
    add_tags: ['wave', 'customer'],
    notes: 'Added from Wave.',
  });
  db.prepare('UPDATE contacts SET wave_customer_id = ? WHERE id = ?').run(c.id, created.id);
  report.created.push(c.name);
  return created.id;
}

const OPEN_INVOICE = ['SENT', 'VIEWED', 'PARTIAL', 'OVERDUE', 'UNPAID'];
const BOOKED_EST = ['ACCEPTED', 'APPROVED', 'CONVERTED'];
const OPEN_EST = ['SENT', 'VIEWED'];

/** Expired in Wave within the last QUOTE_GRACE_DAYS (by due date). */
export const QUOTE_GRACE_DAYS = 45;
export function isRecentlyExpired(d, now = Date.now()) {
  const due = d.due_date ?? d.doc_date;
  return !!due && now - new Date(`${due}T23:59:59Z`).getTime() <= QUOTE_GRACE_DAYS * 86400000;
}

/** quoted | booked | invoiced | paid | expired, from a contact's Wave documents. */
export function stageFor(docs) {
  const real = docs.filter((d) => d.status !== 'DRAFT' && d.status !== 'DELETED');
  if (real.some((d) => d.kind === 'invoice' && OPEN_INVOICE.includes(d.status) && d.amount_due > 0)) return 'invoiced';
  // Accepted work not billed yet keeps them "booked", even if older jobs were paid.
  const billed = (e) => real.some((i) => i.kind === 'invoice' && i.status !== 'DRAFT' && i.doc_date >= e.doc_date && Math.abs(i.total - e.total) < 1);
  if (real.some((d) => d.kind === 'estimate' && BOOKED_EST.slice(0, 2).includes(d.status) && !billed(d))) return 'booked';
  const latest = [...real].sort((a, b) => (a.doc_date < b.doc_date ? 1 : -1))[0];
  if (!latest) return '';
  if (latest.kind === 'invoice') return 'paid';
  if (BOOKED_EST.includes(latest.status)) return 'booked';
  if (OPEN_EST.includes(latest.status)) return 'quoted';
  // Wave auto-expires estimates ~15 days after sending, but an unanswered quote
  // is still worth chasing for a while.
  if (latest.status === 'EXPIRED' && isRecentlyExpired(latest)) return 'quoted';
  // An old quote that lapsed doesn't undo a paying customer.
  if (real.some((d) => d.kind === 'invoice' && d.status === 'PAID')) return 'paid';
  return 'expired';
}

export async function syncWave() {
  if (!loadWave()) return null;
  const report = { at: Date.now(), customers: 0, linked: 0, created: [], skippedNoContactInfo: [], estimates: 0, invoices: 0 };
  const customers = await fetchAll('customers', `id name firstName lastName email mobile phone
    address { addressLine1 addressLine2 city postalCode province { code name } }`);
  const estimates = await fetchAll('estimates', `${DOC_FIELDS} estimateNumber estimateDate`);
  const invoices = await fetchAll('invoices', `${DOC_FIELDS} invoiceNumber invoiceDate`);

  const skipCustomers = new Set(kvGet('wave.ignoreCustomers', []));
  tx(() => {
    const contactByCustomer = new Map();
    for (const c of customers) {
      if (skipCustomers.has(c.id)) continue;
      report.customers++;
      contactByCustomer.set(c.id, linkCustomer(c, report));
    }
    const upsert = db.prepare(`INSERT INTO wave_docs (id, kind, number, wave_customer_id, contact_id, customer_name, status, title, subhead, items,
        total, amount_due, amount_paid, doc_date, due_date, last_sent_at, last_viewed_at, view_url, modified_at, synced_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'))
      ON CONFLICT(id) DO UPDATE SET number=excluded.number, wave_customer_id=excluded.wave_customer_id, contact_id=excluded.contact_id,
        customer_name=excluded.customer_name, status=excluded.status, title=excluded.title, subhead=excluded.subhead, items=excluded.items, total=excluded.total,
        amount_due=excluded.amount_due, amount_paid=excluded.amount_paid, doc_date=excluded.doc_date, due_date=excluded.due_date,
        last_sent_at=excluded.last_sent_at, last_viewed_at=excluded.last_viewed_at, view_url=excluded.view_url,
        modified_at=excluded.modified_at, synced_at=excluded.synced_at`);
    const seen = new Set();
    for (const [kind, list] of [['estimate', estimates], ['invoice', invoices]]) {
      for (const d of list) {
        if (skipCustomers.has(d.customer?.id)) continue;
        seen.add(d.id);
        report[kind === 'estimate' ? 'estimates' : 'invoices']++;
        const items = (d.items ?? []).map((i) => `${i.description ?? ''}${Number(i.quantity) !== 1 ? ` x${i.quantity}` : ''}`.trim()).filter(Boolean).join('; ');
        upsert.run(d.id, kind, kind === 'estimate' ? d.estimateNumber : d.invoiceNumber, d.customer?.id ?? null,
          contactByCustomer.get(d.customer?.id) ?? null, d.customer?.name ?? '', d.status, d.title ?? '', d.subhead ?? '', items,
          money(d.total), money(d.amountDue), money(d.amountPaid),
          kind === 'estimate' ? d.estimateDate : d.invoiceDate, d.dueDate ?? null, d.lastSentAt ?? null, d.lastViewedAt ?? null,
          d.viewUrl ?? null, d.modifiedAt ?? null);
      }
    }
    // Documents deleted in Wave disappear here too.
    for (const { id } of db.prepare('SELECT id FROM wave_docs').all()) {
      if (!seen.has(id)) db.prepare('DELETE FROM wave_docs WHERE id = ?').run(id);
    }

    // Stage per contact, and paying customers get the customer tag.
    const docsByContact = new Map();
    const ignored = new Set(kvGet('wave.ignoreDocs', []));
    const settled = new Set(kvGet('wave.settledEstimates', []));
    for (let d of db.prepare('SELECT * FROM wave_docs WHERE contact_id IS NOT NULL').all()) {
      if (ignored.has(d.id)) continue;
      // Settled outside Wave: counts as paid for the pipeline stage.
      if (settled.has(d.id)) d = { ...d, kind: 'invoice', status: 'PAID', amount_due: 0 };
      docsByContact.set(d.contact_id, [...(docsByContact.get(d.contact_id) ?? []), d]);
    }
    db.prepare(`UPDATE contacts SET stage = ''`).run();
    const lost = new Set(db.prepare(`SELECT contact_id FROM contact_tags WHERE tag = 'lost'`).all().map((r) => r.contact_id));
    for (const [contactId, docs] of docsByContact) {
      let stage = stageFor(docs);
      // They told us no (or we dropped them): not a live quote or booking anymore.
      if ((stage === 'quoted' || stage === 'booked') && lost.has(contactId)) stage = 'expired';
      db.prepare('UPDATE contacts SET stage = ? WHERE id = ?').run(stage, contactId);
      if (['booked', 'invoiced', 'paid'].includes(stage)) {
        db.prepare('INSERT OR IGNORE INTO contact_tags VALUES (?, ?)').run(contactId, 'customer');
      }
    }
  });
  kvSet('worker.wave_sync', { state: 'ok', ...report });
  return report;
}
