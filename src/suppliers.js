// Suppliers: contacts tagged 'supplier' plus what they carry
// and how they like to be reached. Texts and emails to them go through the normal
// outbox (quiet hours and pacing apply) but skip the marketing rules and footers.
import { db, tx } from './db.js';
import { upsertContact, queueOne } from './crm.js';
import { addNote } from './jobs.js';

const TAG = 'supplier';
// Tags a number picks up when it first calls or texts us; they don't fit a supplier.
const LEAD_TAGS = ['new-lead', 'lead'];

const splitList = (v) => [...new Set((Array.isArray(v) ? v : String(v ?? '').split(','))
  .map((x) => String(x).trim()).filter(Boolean))];

function shape(row) {
  const { carries, delivers, ...rest } = row;
  return { ...rest, carries: splitList(carries), delivers: !!delivers };
}

const BASE = `SELECT c.*, coalesce(s.carries, '') carries, coalesce(s.account_no, '') account_no, coalesce(s.hours, '') hours,
                     coalesce(s.website, '') website, coalesce(s.delivers, 0) delivers, coalesce(s.prefers, 'sms') prefers,
                     (SELECT max(at) FROM activity a WHERE a.contact_id = c.id) last_at
              FROM contacts c LEFT JOIN suppliers s ON s.contact_id = c.id
              WHERE c.id IN (SELECT contact_id FROM contact_tags WHERE tag = '${TAG}')`;

/** Suppliers, optionally filtered by free text and/or a material they carry. */
export function listSuppliers({ query, material } = {}) {
  const where = [], params = [];
  if (query) {
    where.push(`(c.company LIKE ? OR c.first_name || ' ' || c.last_name LIKE ? OR coalesce(s.carries, '') LIKE ? OR c.notes LIKE ? OR c.address LIKE ? OR c.phone LIKE ?)`);
    const q = `%${query}%`;
    params.push(q, q, q, q, q, `%${query.replace(/\D/g, '') || query}%`);
  }
  if (material) { where.push(`(',' || lower(replace(coalesce(s.carries, ''), ', ', ',')) || ',') LIKE ?`); params.push(`%,${material.toLowerCase()},%`); }
  const rows = db.prepare(`${BASE}${where.length ? ' AND ' + where.join(' AND ') : ''}
                           ORDER BY lower(coalesce(nullif(c.company, ''), c.first_name))`).all(...params);
  const lastMsg = db.prepare(`SELECT direction, kind, body, at FROM activity WHERE contact_id = ? AND kind IN ('sms','mms','email') ORDER BY at DESC LIMIT 1`);
  return rows.map((r) => ({ ...shape(r), last: lastMsg.get(r.id) ?? null }));
}

export function getSupplier(id) {
  const row = db.prepare(`${BASE} AND c.id = ?`).get(id);
  return row ? shape(row) : null;
}

/** Everything suppliers carry, most common first. */
export function materials() {
  const counts = new Map();
  for (const s of listSuppliers()) {
    for (const m of s.carries) {
      const k = m.toLowerCase();
      counts.set(k, { name: counts.get(k)?.name ?? m, count: (counts.get(k)?.count ?? 0) + 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** Add or edit a supplier. An existing contact with the same phone/email becomes the supplier. */
export function saveSupplier(input) {
  const company = String(input.company ?? '').trim();
  const first = String(input.first_name ?? '').trim();
  if (!company && !first) throw new Error('Give the supplier a name (company or contact person)');
  const prefers = input.prefers ?? 'sms';
  if (!['sms', 'email', 'call'].includes(prefers)) throw new Error('prefers must be sms, email or call');
  return tx(() => {
    const contact = { add_tags: [TAG] };
    if (input.id) contact.id = Number(input.id);
    for (const k of ['first_name', 'last_name', 'company', 'address', 'notes']) if (input[k] !== undefined) contact[k] = String(input[k] ?? '').trim();
    // Blank phone/email on an edit clears it; on a new supplier it's just left out.
    for (const k of ['phone', 'email']) if (input[k] !== undefined && (input.id || input[k])) contact[k] = String(input[k] ?? '').trim() || null;
    if (!input.id && !contact.phone && !contact.email) throw new Error('Add a phone number or email so you can reach them');
    const { id } = upsertContact(contact);
    db.prepare(`DELETE FROM contact_tags WHERE contact_id = ? AND tag IN (${LEAD_TAGS.map(() => '?').join(',')})`).run(id, ...LEAD_TAGS);
    db.prepare(`INSERT INTO suppliers (contact_id, carries, account_no, hours, website, delivers, prefers) VALUES (?,?,?,?,?,?,?)
                ON CONFLICT(contact_id) DO UPDATE SET carries = excluded.carries, account_no = excluded.account_no, hours = excluded.hours,
                  website = excluded.website, delivers = excluded.delivers, prefers = excluded.prefers,
                  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`)
      .run(id, splitList(input.carries).join(', '), String(input.account_no ?? '').trim(), String(input.hours ?? '').trim(),
        String(input.website ?? '').trim(), input.delivers ? 1 : 0, prefers);
    return getSupplier(id);
  });
}

/** Takes someone off the suppliers list. Their contact, texts and notes stay. */
export function removeSupplier(id) {
  return tx(() => {
    db.prepare('DELETE FROM suppliers WHERE contact_id = ?').run(id);
    return { removed: db.prepare('DELETE FROM contact_tags WHERE contact_id = ? AND tag = ?').run(id, TAG).changes > 0 };
  });
}

/**
 * Sends the same request (e.g. "price on 10 sheets of plywood") to one or more suppliers.
 * channel 'auto' uses each supplier's preference, falling back to whatever we have.
 * {{first_name|there}} in the message becomes each supplier's name. With job_id, a note
 * on the job records who was asked.
 */
export function messageSuppliers({ ids, channel = 'auto', subject = '', body, job_id = null, author = '' }) {
  const text = String(body ?? '').trim();
  if (!text) throw new Error('Write the message first');
  if (!ids?.length) throw new Error('Pick at least one supplier');
  const queued = [], skipped = [];
  for (const id of ids.map(Number)) {
    const s = getSupplier(id);
    const name = s ? (s.company || `${s.first_name} ${s.last_name}`.trim()) : `#${id}`;
    if (!s) { skipped.push({ id, name, reason: 'not a supplier' }); continue; }
    let ch = channel;
    if (ch === 'auto') ch = s.prefers === 'email' ? (s.email ? 'email' : 'sms') : (s.phone ? 'sms' : 'email');
    if (ch === 'sms' && !s.phone) { skipped.push({ id, name, reason: 'no phone number' }); continue; }
    if (ch === 'email' && !s.email) { skipped.push({ id, name, reason: 'no email' }); continue; }
    if (ch === 'email' && !subject) throw new Error('Email needs a subject');
    try {
      const r = queueOne({ channel: ch, contact_id: id, subject: ch === 'email' ? subject : '', body: text });
      queued.push({ id, name, channel: ch, to: r.to, message_id: r.message_id });
    } catch (e) {
      skipped.push({ id, name, reason: e.message.replace(/^Not sending: /, '') });
    }
  }
  if (job_id && queued.length) {
    const job = db.prepare('SELECT contact_id FROM jobs WHERE id = ?').get(job_id);
    if (job) {
      addNote({ contact_id: job.contact_id, job_id, author,
        body: `Materials request sent to ${queued.map((q) => q.name).join(', ')}:\n${text.replace(/\{\{\s*first_name\s*(?:\|([^}]*))?\}\}/g, (_, fb) => (fb ?? '').trim())}` });
    }
  }
  return { queued, skipped };
}
