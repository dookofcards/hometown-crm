// Keeps the CRM in step with the texting number: logs texts, adds new texters as leads,
// and honors STOP replies.
import { db, kvGet, kvSet } from './db.js';
import { normalizePhone, upsertContact, setOptOut } from './crm.js';
import { handleInboundText } from './consent.js';
import { listMessages, reasonFor } from './providers/twilio.js';

// CTIA standard opt-out / opt-in keywords; the whole message must be the keyword.
const STOP_RE = /^\s*(stop|stop all|stopall|unsubscribe|cancel|end|quit|revoke|optout|opt out)\s*[.!]*\s*$/i;
const START_RE = /^\s*(start|unstop)\s*[.!]*\s*$/i;

// Toll-free numbers are businesses and bots (verification codes, lenders), not leads.
const TOLL_FREE = /^\+1(800|833|844|855|866|877|888)/;

/** Numbers that never become contacts. */
export function isIgnored(phone) {
  return TOLL_FREE.test(phone);
}

function contactIdFor(phone) {
  return db.prepare('SELECT id FROM contacts WHERE phone = ?').get(phone)?.id ?? null;
}

/**
 * Records one text, once, and acts on it: new numbers become leads, STOP opts out, and a
 * YES to our offers question counts as permission. `source` is twilio, or manual for a
 * reply the owner typed in. Returns what happened so callers can report it.
 */
export function recordText({ id, phone: raw, direction, body = '', at, picture = false, source = 'twilio' }) {
  let phone;
  try { phone = normalizePhone(raw); } catch { return {}; }
  if (!/^\+1\d{10}$/.test(phone)) return {};
  const kind = picture ? 'mms' : 'sms';
  const out = {};
  const externalId = `${source === 'twilio' ? 'tw' : source}:${id}`;
  const seen = db.prepare('SELECT 1 FROM activity WHERE external_id = ?').get(externalId);
  let contactId = contactIdFor(phone);
  if (!contactId && !seen && direction === 'in' && !isIgnored(phone)) {
    contactId = upsertContact({ phone, add_tags: [source, 'new-lead'], notes: `First reached us by text on ${at.slice(0, 10)}.` }).id;
    out.newContact = phone;
  }
  const r = db.prepare(`INSERT OR IGNORE INTO activity (contact_id, address, kind, direction, body, at, source, external_id)
                        VALUES (?,?,?,?,?,?,?,?)`).run(contactId, phone, kind, direction, body || (picture ? '[picture]' : ''), at, source, externalId);
  out.inserted = r.changes > 0;

  // Only act on keywords once, when the message is first seen.
  if (out.inserted && direction === 'in' && kind === 'sms') {
    if (STOP_RE.test(body)) {
      setOptOut(phone, 'sms', true, { source: 'replied STOP', evidence: body });
      out.optOut = phone;
    } else if (START_RE.test(body)) {
      // Re-subscribe lifts the opt-out but does not grant marketing consent.
      setOptOut(phone, 'sms', false, { source: 'replied START', evidence: body });
      out.optIn = phone;
    } else {
      Object.assign(out, handleInboundText({ phone, contactId, body, at }));
    }
  }
  return out;
}

/**
 * One Twilio sync pass: logs new texts and marks ones that Twilio accepted but the
 * carrier never delivered. Twilio filters by day, so each pass re-reads from the day
 * before the last one; anything already logged is skipped.
 */
export async function syncTwilio() {
  const cursor = kvGet('twilio.sync.cursorMs') ?? Date.now() - 6 * 86400000;
  const startedAt = Date.now();
  const report = { at: startedAt, items: 0, newContacts: [], optOuts: [], optIns: [], undelivered: 0 };
  for (const m of await listMessages(new Date(cursor - 86400000).toISOString().slice(0, 10))) recordTwilioMessage(m, report);
  kvSet('twilio.sync.cursorMs', startedAt);
  kvSet('worker.sms_sync', { state: 'ok', ...report });
  return report;
}

export function recordTwilioMessage(m, report) {
  const inbound = m.direction === 'inbound';
  if (!inbound && ['failed', 'undelivered', 'canceled'].includes(m.status)) {
    report.undelivered += db.prepare(`UPDATE messages SET status = 'failed', error = ? WHERE external_id = ? AND status = 'sent'`)
      .run(`Not delivered: ${reasonFor(m.error_code, m.error_message)}`, m.sid).changes;
    db.prepare('DELETE FROM activity WHERE external_id = ?').run(`tw:${m.sid}`);
    return;
  }
  // Still on its way out: pick it up next time, once we know how it ended.
  if (!inbound && !['sent', 'delivered', 'read'].includes(m.status)) return;
  const at = new Date(m.date_sent ?? m.date_created).toISOString();
  const r = recordText({ id: m.sid, phone: inbound ? m.from : m.to, direction: inbound ? 'in' : 'out', body: m.body, at, picture: Number(m.num_media) > 0 });
  if (r.inserted) report.items++;
  if (r.newContact) report.newContacts.push(r.newContact);
  if (r.optOut) report.optOuts.push(r.optOut);
  if (r.optIn) report.optIns.push(r.optIn);
  if (r.consent) (report.consents ??= []).push(r.consent);
  if (r.flagged) (report.flagged ??= []).push(r.flagged);
}
