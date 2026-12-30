// Shared CRM logic used by the MCP server, the dashboard API and the worker.
import { db, tx, kvGet, kvSet } from './db.js';
import { QUOTE_GRACE_DAYS } from './wave-sync.js';
import { loadConfig, dayStartUtc, smsReady, smsAutomatic, emailReady, loadWave } from './config.js';
import { business, businessVars, emailFooter, requireBusinessName } from './business.js';

// ---------- helpers ----------

export function normalizePhone(raw) {
  if (raw == null || raw === '') return null;
  const s = String(raw).trim();
  const digits = s.replace(/\D/g, '');
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  if (s.startsWith('+') && digits.length >= 8) return `+${digits}`;
  throw new Error(`Invalid phone number: ${raw}`);
}

export function normalizeEmail(raw) {
  if (raw == null || raw === '') return null;
  const s = String(raw).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw new Error(`Invalid email: ${raw}`);
  return s;
}

const cleanTags = (tags) =>
  [...new Set((tags ?? []).map((t) => String(t).trim().toLowerCase()).filter(Boolean))];

export function render(template, contact) {
  const vars = {
    ...businessVars(),
    first_name: contact.first_name,
    last_name: contact.last_name,
    name: `${contact.first_name} ${contact.last_name}`.trim(),
    phone: contact.phone,
    email: contact.email,
  };
  // {{first_name}} or {{first_name|there}} (fallback when empty)
  return template.replace(/\{\{\s*(\w+)\s*(?:\|([^}]*))?\}\}/g, (_, key, fallback) => {
    const v = vars[key];
    return v ? String(v) : (fallback ?? '').trim();
  });
}

// Suppliers get plain business messages: no opt-out or unsubscribe footer.
const isSupplier = (c) => !!c && (c.tags ?? db.prepare('SELECT tag FROM contact_tags WHERE contact_id = ?').all(c.id).map((t) => t.tag)).includes('supplier');

function finalizeBody(channel, body, { footer = true } = {}) {
  const cfg = loadConfig();
  if (!footer) return body;
  if (channel === 'sms' && cfg.sms.optOutFooter && !/\bstop\b/i.test(body)) {
    return `${body.trimEnd()}\n${cfg.sms.optOutFooter}`;
  }
  if (channel === 'email') return `${body.trimEnd()}\n\n--\n${emailFooter(cfg)}`;
  return body;
}

// ---------- contacts ----------

function withTags(rows) {
  if (!rows.length) return rows;
  const tagRows = db
    .prepare(`SELECT contact_id, tag FROM contact_tags WHERE contact_id IN (${rows.map(() => '?').join(',')})`)
    .all(...rows.map((r) => r.id));
  const byId = new Map();
  for (const t of tagRows) byId.set(t.contact_id, [...(byId.get(t.contact_id) ?? []), t.tag]);
  return rows.map((r) => ({ ...r, tags: byId.get(r.id) ?? [] }));
}

export function getContact(id) {
  const row = db.prepare('SELECT * FROM contacts WHERE id = ?').get(id);
  return row ? withTags([row])[0] : null;
}

export function listContacts({ tag, exclude_tag, stage, query, limit = 100, offset = 0 } = {}) {
  const where = [];
  const params = [];
  if (stage) {
    where.push('stage = ?');
    params.push(stage);
  }
  if (tag) {
    where.push('id IN (SELECT contact_id FROM contact_tags WHERE tag = ?)');
    params.push(tag.toLowerCase());
  }
  if (exclude_tag) {
    where.push('id NOT IN (SELECT contact_id FROM contact_tags WHERE tag = ?)');
    params.push(exclude_tag.toLowerCase());
  }
  if (query) {
    where.push(`(first_name || ' ' || last_name LIKE ? OR phone LIKE ? OR email LIKE ? OR notes LIKE ?
                 OR address LIKE ? OR company LIKE ?)`);
    const q = `%${query}%`;
    params.push(q, `%${query.replace(/\D/g, '') || query}%`, q, q, q, q);
  }
  const sqlWhere = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) n FROM contacts ${sqlWhere}`).get(...params).n;
  const rows = db
    .prepare(`SELECT * FROM contacts ${sqlWhere} ORDER BY updated_at DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, offset);
  return { total, contacts: withTags(rows) };
}

export function allTags() {
  return db.prepare('SELECT tag, COUNT(*) count FROM contact_tags GROUP BY tag ORDER BY tag').all();
}

const BOOL_FIELDS = ['sms_consent', 'email_consent', 'sms_opt_out', 'email_opt_out'];

/** Appends to the permanent consent record (proof of who agreed to what, when and how). */
export function logConsent({ contact_id = null, address = '', channel, action, source = '', evidence = '' }) {
  if (contact_id && !address) {
    const c = db.prepare('SELECT phone, email FROM contacts WHERE id = ?').get(contact_id);
    address = (channel === 'sms' ? c?.phone : c?.email) ?? '';
  }
  db.prepare('INSERT INTO consent_log (contact_id, address, channel, action, source, evidence) VALUES (?,?,?,?,?,?)')
    .run(contact_id, address, channel, action, source, evidence);
}

export const consentHistory = (contactId) => db.prepare('SELECT * FROM consent_log WHERE contact_id = ? ORDER BY id DESC').all(contactId);

// Records a marketing-consent change on a contact: the flag, when, how, and a log entry.
function applyConsent(id, channel, granted, source, evidence = '') {
  db.prepare(`UPDATE contacts SET ${channel}_consent = ?, ${channel}_consent_at = ?, ${channel}_consent_source = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(granted ? 1 : 0, granted ? new Date().toISOString() : null, granted ? source : '', id);
  logConsent({ contact_id: id, channel, action: granted ? 'granted' : 'withdrawn', source, evidence });
}

/** Create or update a contact. Matches on id, then phone, then email. */
export function upsertContact(input) {
  return tx(() => {
    const phone = input.phone !== undefined ? normalizePhone(input.phone) : undefined;
    const email = input.email !== undefined ? normalizeEmail(input.email) : undefined;
    let existing = null;
    if (input.id) existing = db.prepare('SELECT * FROM contacts WHERE id = ?').get(input.id);
    if (!existing && phone) existing = db.prepare('SELECT * FROM contacts WHERE phone = ?').get(phone);
    if (!existing && email) existing = db.prepare('SELECT * FROM contacts WHERE email = ?').get(email);
    if (input.id && !existing) throw new Error(`No contact with id ${input.id}`);

    const fields = {};
    for (const k of ['first_name', 'last_name', 'company', 'address', 'notes']) if (input[k] !== undefined) fields[k] = String(input[k] ?? '');
    if (phone !== undefined) fields.phone = phone;
    if (email !== undefined) fields.email = email;
    // Consent is applied below (with proof); opt-outs here.
    for (const k of ['sms_opt_out', 'email_opt_out']) if (input[k] !== undefined) fields[k] = input[k] ? 1 : 0;

    let id;
    if (existing) {
      id = existing.id;
      const keys = Object.keys(fields);
      if (keys.length) {
        db.prepare(`UPDATE contacts SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`)
          .run(...keys.map((k) => fields[k]), id);
      }
    } else {
      if (!fields.phone && !fields.email) throw new Error('A contact needs a phone or an email');
      const keys = Object.keys(fields);
      id = Number(
        db.prepare(`INSERT INTO contacts (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
          .run(...keys.map((k) => fields[k])).lastInsertRowid,
      );
    }
    for (const ch of ['sms', 'email']) {
      const v = input[`${ch}_consent`];
      if (v === undefined || !!v === !!existing?.[`${ch}_consent`]) continue;
      if (v && !input[`${ch}_consent_source`] && !input.consent_source) throw new Error(`Say how they agreed to ${ch === 'sms' ? 'texts' : 'emails'} (e.g. "website form, offers box ticked")`);
      applyConsent(id, ch, !!v, input[`${ch}_consent_source`] || input.consent_source || 'removed by hand in the CRM', input.consent_evidence ?? '');
    }
    if (input.tags !== undefined) {
      db.prepare('DELETE FROM contact_tags WHERE contact_id = ?').run(id);
      for (const t of cleanTags(input.tags)) db.prepare('INSERT INTO contact_tags VALUES (?, ?)').run(id, t);
    }
    if (input.add_tags) {
      for (const t of cleanTags(input.add_tags)) db.prepare('INSERT OR IGNORE INTO contact_tags VALUES (?, ?)').run(id, t);
    }
    return { id, created: !existing };
  });
}

export function deleteContact(id) {
  return db.prepare('DELETE FROM contacts WHERE id = ?').run(id).changes > 0;
}

export function tagContacts(ids, { add = [], remove = [] }) {
  return tx(() => {
    for (const id of ids) {
      for (const t of cleanTags(add)) db.prepare('INSERT OR IGNORE INTO contact_tags VALUES (?, ?)').run(id, t);
      for (const t of cleanTags(remove)) db.prepare('DELETE FROM contact_tags WHERE contact_id = ? AND tag = ?').run(id, t);
    }
    return { updated: ids.length };
  });
}

/** Set SMS/email consent for every contact with a tag (or the given ids). Never touches opted-out contacts. */
export function setConsent({ tag, contact_ids, channel, consent, source }) {
  if (!tag && !contact_ids?.length) throw new Error('Provide a tag or contact_ids');
  if (!['sms', 'email'].includes(channel)) throw new Error('channel must be sms or email');
  if (consent && !String(source ?? '').trim()) throw new Error('Say how these people agreed (e.g. "website form, offers box ticked")');
  const where = tag
    ? 'id IN (SELECT contact_id FROM contact_tags WHERE tag = ?)'
    : `id IN (${contact_ids.map(() => '?').join(',')})`;
  const params = tag ? [tag.toLowerCase()] : contact_ids;
  return tx(() => {
    const ids = db.prepare(`SELECT id FROM contacts WHERE ${where} AND ${channel}_opt_out = 0 AND ${channel}_consent != ?`)
      .all(...params, consent ? 1 : 0).map((r) => r.id);
    for (const id of ids) applyConsent(id, channel, consent, consent ? String(source).trim() : (source || 'removed by hand in the CRM'));
    return { updated: ids.length };
  });
}

/** Opt a phone/email in or out. Also cancels anything still queued to that address. */
export function setOptOut(address, channel, optedOut = true, { source = '', evidence = '' } = {}) {
  const isEmail = String(address).includes('@');
  const ch = channel ?? (isEmail ? 'email' : 'sms');
  const addr = isEmail ? normalizeEmail(address) : normalizePhone(address);
  const col = ch === 'sms' ? 'phone' : 'email';
  return tx(() => {
    const r = db.prepare(`UPDATE contacts SET ${ch}_opt_out = ?, updated_at = datetime('now') WHERE ${col} = ?`)
      .run(optedOut ? 1 : 0, addr);
    for (const c of db.prepare(`SELECT id FROM contacts WHERE ${col} = ?`).all(addr)) {
      logConsent({ contact_id: c.id, address: addr, channel: ch, action: optedOut ? 'opted_out' : 'opted_in', source: source || (optedOut ? 'opted out in the CRM' : 'opt-out undone in the CRM'), evidence });
    }
    let cancelled = 0;
    if (optedOut) {
      cancelled = db.prepare(`UPDATE messages SET status = 'cancelled', error = 'recipient opted out'
                              WHERE status = 'queued' AND channel = ? AND to_addr = ?`).run(ch, addr).changes;
    }
    return { address: addr, channel: ch, contacts_updated: r.changes, queued_cancelled: cancelled };
  });
}

// ---------- CSV import ----------

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f.trim())) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim())) rows.push(row);
  return rows;
}

const HEADER_ALIASES = {
  first_name: ['first_name', 'first name', 'firstname', 'first', 'given name'],
  last_name: ['last_name', 'last name', 'lastname', 'last', 'surname', 'family name'],
  name: ['name', 'full name', 'fullname', 'contact'],
  phone: ['phone', 'phone number', 'mobile', 'cell', 'mobile phone', 'number', 'tel'],
  email: ['email', 'e-mail', 'email address'],
  tags: ['tags', 'tag', 'groups', 'labels'],
  notes: ['notes', 'note', 'comments'],
  address: ['address', 'street address', 'property address', 'location'],
  company: ['company', 'organization', 'business'],
  sms_consent: ['sms_consent', 'sms consent', 'text consent'],
  email_consent: ['email_consent', 'email consent'],
};

export function importCsv(text, { tags = [], sms_consent, email_consent, consent_source } = {}) {
  const rows = parseCsv(text.replace(/^﻿/, ''));
  if (rows.length < 2) throw new Error('CSV needs a header row and at least one data row');
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = {};
  for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
    const idx = header.findIndex((h) => aliases.includes(h));
    if (idx >= 0) col[key] = idx;
  }
  if (col.phone === undefined && col.email === undefined) throw new Error(`No phone or email column found in: ${header.join(', ')}`);
  const truthy = (v) => /^(1|y|yes|true|x)$/i.test(String(v ?? '').trim());
  const result = { created: 0, updated: 0, errors: [] };
  rows.slice(1).forEach((r, i) => {
    const get = (k) => (col[k] !== undefined ? (r[col[k]] ?? '').trim() : undefined);
    try {
      let first = get('first_name'), last = get('last_name');
      if (first === undefined && get('name')) {
        const parts = get('name').split(/\s+/);
        first = parts.shift();
        last = parts.join(' ');
      }
      const input = {
        first_name: first ?? '',
        last_name: last ?? '',
        phone: get('phone') || undefined,
        email: get('email') || undefined,
        notes: get('notes'),
        address: get('address'),
        company: get('company'),
        add_tags: [...tags, ...(get('tags') ? get('tags').split(/[;|]/) : [])],
      };
      input.consent_source = consent_source ? `CSV import: ${consent_source}` : 'CSV import';
      if (col.sms_consent !== undefined) input.sms_consent = truthy(get('sms_consent'));
      else if (sms_consent !== undefined) input.sms_consent = sms_consent;
      if (col.email_consent !== undefined) input.email_consent = truthy(get('email_consent'));
      else if (email_consent !== undefined) input.email_consent = email_consent;
      const { created } = upsertContact(input);
      created ? result.created++ : result.updated++;
    } catch (e) {
      result.errors.push(`row ${i + 2}: ${e.message}`);
    }
  });
  return result;
}

// ---------- audiences & campaigns ----------

function audience(channel, tags, match, { contactIds = [], purpose = 'marketing' } = {}) {
  const cfg = loadConfig();
  const t = cleanTags(tags);
  let rows;
  if (contactIds.length) {
    rows = db.prepare(`SELECT * FROM contacts WHERE id IN (${contactIds.map(() => '?').join(',')})`).all(...contactIds);
  } else if (purpose === 'service') {
    throw new Error('Service messages need a hand-picked list of contacts (contact_ids), not tags');
  } else if (!t.length) rows = db.prepare('SELECT * FROM contacts').all();
  else if (match === 'all') {
    rows = db.prepare(`SELECT * FROM contacts WHERE id IN (
        SELECT contact_id FROM contact_tags WHERE tag IN (${t.map(() => '?').join(',')})
        GROUP BY contact_id HAVING COUNT(*) = ?)`).all(...t, t.length);
  } else {
    rows = db.prepare(`SELECT * FROM contacts WHERE id IN (
        SELECT contact_id FROM contact_tags WHERE tag IN (${t.map(() => '?').join(',')}))`).all(...t);
  }
  const eligible = [], skipped = [];
  for (const c of rows) {
    const reason = purpose !== 'service' && isSupplier(c) ? 'supplier (not for marketing)' : ineligibleReason(c, channel, cfg, purpose);
    reason ? skipped.push({ contact: c, reason }) : eligible.push(c);
  }
  return { eligible, skipped };
}

/**
 * Why a contact can't receive this message (null = OK). Opt-outs always apply.
 * Marketing needs consent on file; a 'service' message (about work the customer
 * booked: scheduling, visits) does not.
 */
export function ineligibleReason(c, channel, cfg = loadConfig(), purpose = 'marketing') {
  const marketing = purpose !== 'service';
  if (channel === 'sms') {
    if (!smsReady(cfg)) return 'texting is not set up';
    if (!c.phone) return 'no phone';
    if (c.sms_opt_out) return 'opted out of SMS';
    if (marketing && cfg.sms.requireConsent && !c.sms_consent) return 'no SMS consent on file';
  } else {
    if (!emailReady()) return 'email is not set up';
    if (!c.email) return 'no email';
    if (c.email_opt_out) return 'opted out of email';
    if (marketing && cfg.email.requireConsent && !c.email_consent) return 'no email consent on file';
  }
  return null;
}

const parseCampaign = (c) => c && { ...c, tags: JSON.parse(c.tags), contact_ids: JSON.parse(c.contact_ids || '[]') };
const audienceOf = (c) => audience(c.channel, c.tags, c.tag_match, { contactIds: c.contact_ids, purpose: c.purpose });

export function createCampaign({ name, channel, subject = '', body, tags = [], tag_match = 'any', purpose = 'marketing', contact_ids = [] }) {
  if (channel === 'email' && !subject) throw new Error('Email campaigns need a subject');
  if (!['marketing', 'service'].includes(purpose)) throw new Error('purpose must be marketing or service');
  if (purpose === 'service' && !contact_ids.length) throw new Error('Service messages need a hand-picked list of contacts');
  const id = db.prepare('INSERT INTO campaigns (name, channel, subject, body, tags, tag_match, purpose, contact_ids) VALUES (?,?,?,?,?,?,?,?)')
    .run(name, channel, subject, body, JSON.stringify(cleanTags(tags)), tag_match, purpose, JSON.stringify(contact_ids.map(Number))).lastInsertRowid;
  return getCampaign(Number(id));
}

export function updateCampaign(id, patch) {
  const c = getCampaign(id);
  if (!c) throw new Error(`No campaign ${id}`);
  if (c.status !== 'draft') throw new Error(`Campaign ${id} is ${c.status}; only drafts can be edited`);
  const next = { ...c, ...patch };
  db.prepare('UPDATE campaigns SET name=?, subject=?, body=?, tags=?, tag_match=? WHERE id=?')
    .run(next.name, next.subject, next.body, JSON.stringify(cleanTags(next.tags)), next.tag_match, id);
  return getCampaign(id);
}

export function getCampaign(id) {
  return parseCampaign(db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id));
}

export function campaignStats(id) {
  const rows = db.prepare('SELECT status, COUNT(*) n FROM messages WHERE campaign_id = ? GROUP BY status').all(id);
  return Object.fromEntries(rows.map((r) => [r.status, r.n]));
}

export function listCampaigns() {
  return db.prepare('SELECT * FROM campaigns ORDER BY id DESC').all()
    .map((c) => ({ ...parseCampaign(c), stats: campaignStats(c.id) }));
}

export function previewCampaign(id) {
  const c = getCampaign(id);
  if (!c) throw new Error(`No campaign ${id}`);
  const { eligible, skipped } = audienceOf(c);
  const reasons = {};
  for (const s of skipped) reasons[s.reason] = (reasons[s.reason] ?? 0) + 1;
  return {
    campaign: c,
    will_send: eligible.length,
    skipped: skipped.length,
    skipped_reasons: reasons,
    samples: eligible.slice(0, 3).map((ct) => ({
      to: c.channel === 'sms' ? ct.phone : ct.email,
      subject: c.channel === 'email' ? render(c.subject, ct) : undefined,
      body: finalizeBody(c.channel, render(c.body, ct)),
    })),
  };
}

export function launchCampaign(id) {
  return tx(() => {
    const c = getCampaign(id);
    if (!c) throw new Error(`No campaign ${id}`);
    if (c.status !== 'draft') throw new Error(`Campaign ${id} is already ${c.status}`);
    requireBusinessName();
    if (c.channel === 'email' && c.purpose !== 'service' && !business().address && !loadConfig().email.footer) {
      throw new Error('Marketing emails must show a postal address. Add yours in Settings first');
    }
    const { eligible, skipped } = audienceOf(c);
    if (!eligible.length) throw new Error('No eligible recipients');
    const ins = db.prepare(`INSERT INTO messages (campaign_id, contact_id, channel, to_addr, subject, body, status, error)
                            VALUES (?,?,?,?,?,?,?,?)`);
    for (const ct of eligible) {
      ins.run(id, ct.id, c.channel, c.channel === 'sms' ? ct.phone : ct.email,
        render(c.subject, ct), finalizeBody(c.channel, render(c.body, ct)), 'queued', null);
    }
    for (const { contact: ct, reason } of skipped) {
      ins.run(id, ct.id, c.channel, (c.channel === 'sms' ? ct.phone : ct.email) ?? '', '', '', 'skipped', reason);
    }
    db.prepare(`UPDATE campaigns SET status = 'sending', launched_at = datetime('now') WHERE id = ?`).run(id);
    return { campaign_id: id, queued: eligible.length, skipped: skipped.length };
  });
}

export function controlCampaign(id, action) {
  const c = getCampaign(id);
  if (!c) throw new Error(`No campaign ${id}`);
  const allowed = { pause: ['sending'], resume: ['paused'], cancel: ['draft', 'sending', 'paused'] };
  if (!allowed[action]?.includes(c.status)) throw new Error(`Cannot ${action} a campaign that is ${c.status}`);
  return tx(() => {
    const status = { pause: 'paused', resume: 'sending', cancel: 'cancelled' }[action];
    db.prepare('UPDATE campaigns SET status = ? WHERE id = ?').run(status, id);
    if (action === 'cancel') {
      db.prepare(`UPDATE messages SET status = 'cancelled' WHERE campaign_id = ? AND status = 'queued'`).run(id);
    }
    return { ...getCampaign(id), stats: campaignStats(id) };
  });
}

/**
 * Queue a single message (outside a campaign). Opt-outs are always respected; marketing
 * consent is checked for customers. Messages to suppliers are business orders, not marketing.
 */
export function queueOne({ channel, contact_id, to, subject = '', body }) {
  requireBusinessName();
  if (!(channel === 'sms' ? smsReady() : emailReady())) throw new Error(`Not sending: ${channel === 'sms' ? 'texting' : 'email'} is not set up`);
  let contact = null;
  let addr;
  if (contact_id) {
    contact = getContact(contact_id);
    if (!contact) throw new Error(`No contact ${contact_id}`);
  } else {
    addr = channel === 'sms' ? normalizePhone(to) : normalizeEmail(to);
    contact = db.prepare(`SELECT * FROM contacts WHERE ${channel === 'sms' ? 'phone' : 'email'} = ?`).get(addr) ?? null;
  }
  const supplier = isSupplier(contact);
  if (contact) {
    const reason = ineligibleReason(contact, channel, undefined, supplier ? 'service' : 'marketing');
    if (reason) throw new Error(`Not sending: ${reason}`);
    addr = channel === 'sms' ? contact.phone : contact.email;
  }
  if (channel === 'email' && !subject) throw new Error('Email needs a subject');
  const vars = contact ?? { first_name: '', last_name: '' };
  const id = db.prepare(`INSERT INTO messages (contact_id, channel, to_addr, subject, body) VALUES (?,?,?,?,?)`)
    .run(contact?.id ?? null, channel, addr, render(subject, vars), finalizeBody(channel, render(body, vars), { footer: !supplier })).lastInsertRowid;
  return { message_id: Number(id), to: addr, queued: true };
}

/** Marks campaigns with nothing left to send as done. */
export function finishCampaigns() {
  db.prepare(`UPDATE campaigns SET status = 'done' WHERE status = 'sending' AND NOT EXISTS (
    SELECT 1 FROM messages WHERE campaign_id = campaigns.id AND status IN ('queued','sending'))`).run();
}

/** Sending by hand: texts waiting for the owner to send from their own phone or app, oldest first. */
export function textsToSend() {
  return db.prepare(`SELECT m.*, trim(c.first_name || ' ' || c.last_name) contact_name, c.company
    FROM messages m LEFT JOIN contacts c ON c.id = m.contact_id LEFT JOIN campaigns k ON k.id = m.campaign_id
    WHERE m.channel = 'sms' AND m.status = 'queued' AND (m.campaign_id IS NULL OR k.status = 'sending') ORDER BY m.id`).all();
}

/** The owner sent a waiting text themselves (sent = true), or decided not to. */
export function resolveManualText(id, sent) {
  if (loadConfig().sms.provider !== 'manual') throw new Error('Texts are sent automatically right now');
  const r = db.prepare(`UPDATE messages SET status = ?, sent_at = CASE WHEN ? THEN datetime('now') END, error = ?
                        WHERE id = ? AND channel = 'sms' AND status = 'queued'`).run(sent ? 'sent' : 'cancelled', sent ? 1 : 0, sent ? null : 'not sent', id);
  if (!r.changes) throw new Error('That text is no longer waiting');
  finishCampaigns();
  return { ok: true };
}

export function listMessages({ campaign_id, status, channel, limit = 50 } = {}) {
  const where = [], params = [];
  if (campaign_id) { where.push('m.campaign_id = ?'); params.push(campaign_id); }
  if (status) { where.push('m.status = ?'); params.push(status); }
  if (channel) { where.push('m.channel = ?'); params.push(channel); }
  return db.prepare(`SELECT m.*, trim(c.first_name || ' ' || c.last_name) contact_name
                     FROM messages m LEFT JOIN contacts c ON c.id = m.contact_id
                     ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
                     ORDER BY m.id DESC LIMIT ?`).all(...params, limit);
}

// ---------- activity ----------

/**
 * A contact's full history: texts, calls and emails plus messages sent by the
 * CRM, newest first.
 */
export function contactHistory(contactId, { limit = 200 } = {}) {
  const activity = db.prepare(`SELECT 'activity' src, id, kind, direction, body, detail, at, source
                               FROM activity WHERE contact_id = ? ORDER BY at DESC LIMIT ?`).all(contactId, limit);
  const sent = db.prepare(`SELECT 'crm' src, m.id, m.channel kind, 'out' direction,
                                  CASE WHEN m.subject != '' THEN m.subject || char(10) || m.body ELSE m.body END body,
                                  coalesce(c.name, '') detail,
                                  replace(coalesce(m.sent_at, m.created_at), ' ', 'T') || 'Z' at, m.status source
                           FROM messages m LEFT JOIN campaigns c ON c.id = m.campaign_id
                           WHERE m.contact_id = ? AND m.status NOT IN ('skipped') ORDER BY m.id DESC LIMIT ?`).all(contactId, limit);
  // A text the CRM sent also comes back from the texting service's sync; show it once
  // (keep the CRM copy, which knows the campaign).
  const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const crmTexts = sent.filter((m) => m.kind === 'sms' && m.source === 'sent');
  const deduped = activity.filter((a) => !(a.kind === 'sms' && a.direction === 'out'
    && crmTexts.some((m) => norm(m.body) === norm(a.body) && Math.abs(new Date(m.at) - new Date(a.at)) < 15 * 60000)));
  return [...deduped, ...sent].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, limit);
}

/** Recent inbound texts, voicemails, calls and emails across all contacts (the "inbox"). */
export function recentActivity({ direction = 'in', kinds, limit = 100, since } = {}) {
  const where = ['a.direction = ?'];
  const params = [direction];
  if (kinds?.length) { where.push(`a.kind IN (${kinds.map(() => '?').join(',')})`); params.push(...kinds); }
  if (since) { where.push('a.at >= ?'); params.push(since); }
  return db.prepare(`SELECT a.*, trim(c.first_name || ' ' || c.last_name) contact_name, c.company
                     FROM activity a LEFT JOIN contacts c ON c.id = a.contact_id
                     WHERE ${where.join(' AND ')} AND a.contact_id IS NOT NULL
                     ORDER BY a.at DESC LIMIT ?`).all(...params, limit);
}

/**
 * Contacts whose latest interaction is an unanswered inbound text, voicemail or
 * email (within `days`). Vendors and internal numbers are left out.
 */
export function needsReply({ days = 14 } = {}) {
  const since = new Date(Date.now() - days * 86400000).toISOString();
  // Inbound messages newer than our last outbound text/email/call to that contact.
  const rows = db.prepare(`
    WITH ours AS (
      SELECT contact_id, at FROM activity WHERE direction = 'out' AND contact_id IS NOT NULL
      UNION ALL
      SELECT contact_id, replace(sent_at, ' ', 'T') || '.000Z' FROM messages WHERE status = 'sent' AND contact_id IS NOT NULL
    ), last_ours AS (SELECT contact_id, max(at) at FROM ours GROUP BY contact_id)
    SELECT a.*, trim(c.first_name || ' ' || c.last_name) contact_name, c.company
    FROM activity a
    JOIN contacts c ON c.id = a.contact_id
    LEFT JOIN last_ours o ON o.contact_id = a.contact_id
    WHERE a.direction = 'in' AND a.kind IN ('sms', 'mms', 'voicemail', 'email') AND a.at >= ?
      AND (o.at IS NULL OR a.at > o.at)
      AND c.id NOT IN (SELECT contact_id FROM contact_tags
                       WHERE tag IN ('vendor', 'internal', 'lost', 'other', 'possible-scam', 'blocked'))
    ORDER BY a.at DESC`).all(since);
  // One row per contact: their latest message that actually needs an answer.
  const byContact = new Map();
  for (const r of rows) {
    if (isAcknowledgement(r.body) || byContact.has(r.contact_id)) continue;
    byContact.set(r.contact_id, { ...r, waiting: rows.filter((x) => x.contact_id === r.contact_id).length });
  }
  return [...byContact.values()];
}

// iMessage tapbacks ("Liked “…”", "👍 to “…”"), short conversation-enders, and
// thank-you notes that don't ask anything.
const TAPBACK = /^(liked|loved|disliked|laughed at|emphasized|questioned)\s+(“|"|an image)|^\S{1,3}\s+to\s+“/i;
const CLOSER = /^(ok(ay)?|k|thanks?|thank you|ty|great|perfect|sounds good|sounds great|cool|awesome|got it|will do|yes|yep|sure|sent|done|see you( then| soon)?|👍)\b[\s\w!.,'’😁🙂😊👍❤️-]{0,40}$/iu;
const THANKS = /\b(thanks?|thank you|appreciate)\b/i;
const ASKS = /\?|\b(can you|could you|would you|please|when|what time|how much|let me know)\b/i;

export function isAcknowledgement(body = '') {
  const b = body.replace(/[​-‍﻿]/g, '').trim();
  if (TAPBACK.test(b)) return true;
  if (b.length <= 60 && CLOSER.test(b)) return true;
  return b.length <= 120 && THANKS.test(b) && !ASKS.test(b);
}

// ---------- Wave money ----------

const daysSince = (d) => (d ? Math.floor((Date.now() - new Date(d).getTime()) / 86400000) : null);

export const waveDoc = (id) => db.prepare('SELECT * FROM wave_docs WHERE id = ?').get(id) ?? null;

/** Ties a Wave customer to a contact (kept across syncs, even without matching phone/email). */
export function linkWaveCustomer(contactId, waveCustomerId) {
  kvSet('wave.manualLinks', { ...kvGet('wave.manualLinks', {}), [waveCustomerId]: contactId });
  db.prepare('UPDATE contacts SET wave_customer_id = ? WHERE id = ?').run(waveCustomerId, contactId);
  db.prepare('UPDATE wave_docs SET contact_id = ? WHERE wave_customer_id = ?').run(contactId, waveCustomerId);
}

/** A contact's Wave estimates and invoices, newest first. */
export function contactDocs(contactId) {
  return db.prepare(`SELECT * FROM wave_docs WHERE contact_id = ? AND status != 'DELETED' ORDER BY doc_date DESC, number DESC`).all(contactId);
}

/**
 * Money picture from Wave: unpaid invoices, quotes waiting on the customer,
 * accepted estimates not yet invoiced (jobs to do), and recent revenue.
 */
export function waveOverview() {
  // Ignored (fake) docs and estimates settled outside Wave never show as open work.
  const ignored = new Set([...kvGet('wave.ignoreDocs', []), ...kvGet('wave.settledEstimates', [])]);
  const drafts = db.prepare(`SELECT * FROM wave_docs WHERE kind = 'invoice' AND status = 'DRAFT'`).all();
  const withContact = (where) => db.prepare(`
    SELECT d.*, trim(c.first_name || ' ' || c.last_name) contact_name, c.phone, c.email,
           (SELECT count(*) FROM followups f WHERE f.estimate_id = d.id) followups,
           (SELECT max(f.at) FROM followups f WHERE f.estimate_id = d.id) last_followup_at
    FROM wave_docs d LEFT JOIN contacts c ON c.id = d.contact_id
    WHERE ${where} ORDER BY d.doc_date`).all()
    .filter((d) => !ignored.has(d.id))
    // A draft invoice already made for an accepted estimate.
    .map((d) => ({ ...d, draft_invoice: d.kind === 'estimate'
      ? drafts.find((i) => i.wave_customer_id === d.wave_customer_id && Math.abs(i.total - d.total) < 1)?.number ?? null : null }));
  const owed = withContact(`d.kind = 'invoice' AND d.amount_due > 0 AND d.status NOT IN ('DRAFT', 'PAID', 'OVERPAID')`)
    .map((d) => ({ ...d, days_since_sent: daysSince(d.last_sent_at ?? d.doc_date), days_overdue: d.due_date && daysSince(d.due_date) > 0 ? daysSince(d.due_date) : 0 }));
  // Open quotes, plus ones Wave expired recently that were never answered.
  const openQuotes = withContact(`d.kind = 'estimate' AND (d.status IN ('SENT', 'VIEWED')
      OR (d.status = 'EXPIRED' AND coalesce(d.due_date, d.doc_date) >= date('now', '-${QUOTE_GRACE_DAYS} days')))
      AND (d.contact_id IS NULL OR d.contact_id NOT IN (SELECT contact_id FROM contact_tags WHERE tag = 'lost'))`)
    .map((d) => ({ ...d, days_since_sent: daysSince(d.last_sent_at ?? d.doc_date), viewed: !!d.last_viewed_at, expired: d.status === 'EXPIRED' }));
  // Accepted estimates not yet billed. Many get invoiced separately instead of
  // converted, so a later invoice to the same customer for the same amount counts.
  const toDo = withContact(`d.kind = 'estimate' AND d.status IN ('ACCEPTED', 'APPROVED')
      AND NOT EXISTS (SELECT 1 FROM wave_docs i WHERE i.kind = 'invoice' AND i.status != 'DRAFT'
                      AND i.wave_customer_id = d.wave_customer_id AND i.doc_date >= d.doc_date
                      AND abs(i.total - d.total) < 1)
      AND (d.contact_id IS NULL OR d.contact_id NOT IN (SELECT contact_id FROM contact_tags WHERE tag = 'lost'))`)
    .map((d) => ({ ...d, days_since_accepted: daysSince(d.modified_at) }));
  const draftDocs = withContact(`d.status = 'DRAFT'`);
  const sum = (rows, k) => Math.round(rows.reduce((s, r) => s + r[k], 0) * 100) / 100;
  const paid30 = db.prepare(`SELECT coalesce(sum(amount_paid), 0) n FROM wave_docs WHERE kind = 'invoice' AND status = 'PAID'
                             AND doc_date >= date('now', '-30 days')`).get().n;
  return {
    totals: { owed: sum(owed, 'amount_due'), open_quotes: sum(openQuotes, 'total'), booked_not_invoiced: sum(toDo, 'total'), invoiced_paid_last_30_days: Math.round(paid30 * 100) / 100 },
    owed, open_quotes: openQuotes, booked_not_invoiced: toDo, drafts: draftDocs,
  };
}

// ---------- pipeline board ----------

const NOT_PIPELINE = ['call-only', 'vendor', 'supplier', 'internal', 'job-applicant', 'other', 'possible-scam', 'blocked', 'lost'];

/**
 * Contacts grouped for the pipeline board (lead → quoted → booked → invoiced → paid),
 * each with the dollar value that matters at that stage and their latest activity.
 */
export function pipeline({ paidDays = 60 } = {}) {
  const ignored = new Set([...kvGet('wave.ignoreDocs', []), ...kvGet('wave.settledEstimates', [])]);
  const settled = new Set(kvGet('wave.settledEstimates', []));
  const excluded = db.prepare(`SELECT DISTINCT contact_id FROM contact_tags WHERE tag IN (${NOT_PIPELINE.map(() => '?').join(',')})`)
    .all(...NOT_PIPELINE).map((r) => r.contact_id);
  const skip = new Set(excluded);
  const lastAct = db.prepare(`SELECT at, kind, direction, body FROM activity WHERE contact_id = ? ORDER BY at DESC LIMIT 1`);
  const docsOf = db.prepare(`SELECT * FROM wave_docs WHERE contact_id = ? AND status NOT IN ('DRAFT','DELETED')`);
  const card = (c) => {
    const docs = docsOf.all(c.id).filter((d) => !ignored.has(d.id) || settled.has(d.id));
    let value = 0;
    if (c.stage === 'quoted') value = Math.max(0, ...docs.filter((d) => d.kind === 'estimate' && !['ACCEPTED', 'APPROVED', 'CONVERTED'].includes(d.status)).map((d) => d.total));
    if (c.stage === 'booked') value = docs.filter((d) => d.kind === 'estimate' && ['ACCEPTED', 'APPROVED'].includes(d.status)).reduce((s, d) => s + d.total, 0);
    if (c.stage === 'invoiced') value = docs.filter((d) => d.kind === 'invoice').reduce((s, d) => s + d.amount_due, 0);
    if (c.stage === 'paid') {
      value = docs.filter((d) => d.kind === 'invoice' && d.status === 'PAID').reduce((s, d) => s + d.amount_paid, 0)
        + docs.filter((d) => settled.has(d.id)).reduce((s, d) => s + d.total, 0); // paid outside Wave
    }
    const a = lastAct.get(c.id);
    return { id: c.id, name: `${c.first_name} ${c.last_name}`.trim() || c.company || c.phone || c.email, company: c.company,
      phone: c.phone, email: c.email, address: c.address, stage: c.stage || 'lead', value: Math.round(value * 100) / 100,
      last_at: a?.at ?? c.updated_at,
      last: a ? `${a.direction === 'in' ? '' : 'You: '}${(a.kind === 'mms' && (!a.body || /^MMS Message/.test(a.body)) ? 'Picture message' : a.body || '').replace(/\s+/g, ' ').slice(0, 90)}` : '' };
  };
  const cols = { lead: [], quoted: [], booked: [], invoiced: [], paid: [] };
  const leads = db.prepare(`SELECT * FROM contacts WHERE stage = '' AND id IN (SELECT contact_id FROM contact_tags WHERE tag IN ('lead','new-lead'))`).all();
  for (const c of leads) if (!skip.has(c.id)) cols.lead.push(card(c));
  for (const stage of ['quoted', 'booked', 'invoiced', 'paid']) {
    for (const c of db.prepare('SELECT * FROM contacts WHERE stage = ?').all(stage)) if (!skip.has(c.id) || stage !== 'quoted') cols[stage].push(card(c));
  }
  const cutoff = new Date(Date.now() - paidDays * 86400000).toISOString();
  cols.paid = cols.paid.filter((c) => c.last_at >= cutoff);
  for (const k of Object.keys(cols)) cols[k].sort((a, b) => (a.last_at < b.last_at ? 1 : -1));
  return cols;
}

export function status() {
  const cfg = loadConfig();
  const counts = db.prepare(`SELECT channel, status, COUNT(*) n FROM messages GROUP BY channel, status`).all();
  const today = db.prepare(`SELECT channel, COUNT(*) n FROM messages
                            WHERE status = 'sent' AND sent_at >= ? GROUP BY channel`).all(dayStartUtc(cfg.timezone));
  const heartbeat = kvGet('worker.heartbeat');
  return {
    worker_running: !!heartbeat && Date.now() - heartbeat < 15000,
    business: business(cfg).name,
    sms_provider: cfg.sms.provider,
    sms: smsReady(cfg) ? kvGet('worker.sms', { state: 'unknown' }) : { state: 'not_configured' },
    sms_sync: smsAutomatic(cfg) ? kvGet('worker.sms_sync', { state: 'unknown' }) : { state: smsReady(cfg) ? 'manual' : 'not_configured' },
    texts_to_send: cfg.sms.provider === 'manual' ? textsToSend().length : 0,
    email: emailReady() ? kvGet('worker.email', { state: 'unknown' }) : { state: 'not_configured' },
    email_sync: emailReady() ? kvGet('worker.email_sync', { state: 'unknown' }) : { state: 'not_configured' },
    wave_sync: loadWave() ? kvGet('worker.wave_sync', { state: 'unknown' }) : { state: 'not_configured' },
    sms_dry_run: cfg.sms.dryRun,
    sent_today: Object.fromEntries(today.map((r) => [r.channel, r.n])),
    daily_caps: { sms: cfg.sms.dailyCap, email: cfg.email.dailyCap },
    quiet_hours: cfg.quietHours,
    timezone: cfg.timezone,
    message_counts: counts,
    contacts: db.prepare('SELECT COUNT(*) n FROM contacts').get().n,
  };
}
