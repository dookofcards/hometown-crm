// Keeps the CRM in step with the texting service (Twilio or Grasshopper): logs texts/calls/voicemails as
// activity, adds new callers/texters as leads, and honors STOP replies.
import { db, kvGet, kvSet } from './db.js';
import { loadConfig } from './config.js';
import { normalizePhone, upsertContact, setOptOut } from './crm.js';
import { handleInboundText } from './consent.js';
import { listMessages, reasonFor } from './providers/twilio.js';

// CTIA standard opt-out / opt-in keywords; the whole message must be the keyword.
const STOP_RE = /^\s*(stop|stop all|stopall|unsubscribe|cancel|end|quit|revoke|optout|opt out)\s*[.!]*\s*$/i;
const START_RE = /^\s*(start|unstop)\s*[.!]*\s*$/i;

const KIND = { SMS: 'sms', MMS: 'mms', Call: 'call', Voicemail: 'voicemail' };

// Toll-free numbers are businesses and bots (verification codes, lenders), not leads.
const TOLL_FREE = /^\+1(800|833|844|855|866|877|888)/;

/** Numbers that never become contacts: toll-free, plus ones marked "skip" during review. */
export function isIgnored(phone) {
  return TOLL_FREE.test(phone) || kvGet('gh.ignoreNumbers', []).includes(phone);
}

function contactIdFor(phone) {
  return db.prepare('SELECT id FROM contacts WHERE phone = ?').get(phone)?.id ?? null;
}

function describeCall(i) {
  const mins = i.callDuration ? `${Math.max(1, Math.round(i.callDuration / 60))} min` : '';
  const what = [i.legType, i.legTypeSubText].filter(Boolean).join(' – ');
  return [`${i.direction === 'Inbound' ? 'Incoming' : 'Outgoing'} call`, mins, what].filter(Boolean).join(', ')
    + (i.summary ? `\n${i.summary}` : '');
}

const ID_PREFIX = { grasshopper: 'gh', twilio: 'tw' };

/**
 * Records one text, call or voicemail (in Grasshopper's timeline format). Returns what happened so callers can report it.
 * `transcript` (optional) is the full call transcript text.
 */
export function ingestItem(i, { transcript = '', voicemailText = '', createContacts = true, source = 'grasshopper' } = {}) {
  const kind = KIND[i.itemType];
  if (!kind) return {};
  let phone;
  try { phone = normalizePhone(i.otherNumber); } catch { return {}; }
  if (!/^\+1\d{10}$/.test(phone)) return {};
  const direction = i.direction === 'Inbound' ? 'in' : 'out';
  const out = {};

  const externalId = `${ID_PREFIX[source]}:${i.id}`;
  const seen = db.prepare('SELECT 1 FROM activity WHERE external_id = ?').get(externalId);
  let contactId = contactIdFor(phone);
  if (!contactId && !seen && createContacts && direction === 'in' && !isIgnored(phone)) {
    const blocked = !!i.isBlocked;
    contactId = upsertContact({
      phone,
      add_tags: [source, blocked ? 'blocked' : 'new-lead'],
      notes: `First reached us by ${kind === 'call' ? 'phone' : kind === 'voicemail' ? 'voicemail' : 'text'} on ${i.timeStamp.slice(0, 10)}.`,
      ...(blocked ? { sms_opt_out: true, email_opt_out: true } : {}),
    }).id;
    out.newContact = phone;
  }

  let body = '';
  let detail = '';
  if (kind === 'sms' || kind === 'mms') body = i.body ?? (kind === 'mms' ? '[picture]' : '');
  else if (kind === 'call') { body = describeCall(i); detail = transcript || i.callTranscriptionSnippet || ''; }
  else body = voicemailText || i.machineTranscription || '[voicemail]';

  const r = db.prepare(`INSERT OR IGNORE INTO activity (contact_id, address, kind, direction, body, detail, at, source, external_id)
                        VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(contactId, phone, kind, direction, body, detail,
      new Date(Number(i.epochTime)).toISOString(), source, externalId);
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
      Object.assign(out, handleInboundText({ phone, contactId, body, at: new Date(Number(i.epochTime)).toISOString() }));
    }
  }
  return out;
}

let gh = null;

/** One incremental sync pass. Requires the Grasshopper desktop app to be reachable. */
export async function syncGrasshopper() {
  const { openSession } = await import('./providers/grasshopper-api.js');
  gh ??= await openSession();
  const cursor = kvGet('gh.sync.cursorMs') ?? Date.now() - 24 * 3600 * 1000;
  const report = { at: Date.now(), conversations: 0, items: 0, newContacts: [], optOuts: [], optIns: [] };

  // Conversations are sorted newest first; collect the ones touched since the cursor.
  const changed = [];
  let before = null;
  for (;;) {
    let page;
    try {
      page = await gh.conversationsPage({ before });
    } catch (e) {
      gh = null; // token or page may have changed; reconnect next time
      throw e;
    }
    if (!page?.length) break;
    const fresh = page.filter((c) => Number(c.epochTime) > cursor);
    changed.push(...fresh);
    if (fresh.length < page.length || page.length < 50) break;
    before = page.at(-1);
  }

  // Transcripts show up a few minutes after a call ends; retry recent ones.
  const pending = [];
  for (const p of kvGet('gh.sync.pendingTranscripts', [])) {
    const text = (await gh.transcript(p.callGroupId).catch(() => null))?.Transcript;
    if (text) db.prepare('UPDATE activity SET detail = ? WHERE external_id = ?').run(text, p.externalId);
    else if (Date.now() < p.until) pending.push(p);
  }

  let maxEpoch = cursor;
  for (const num of new Set(changed.map((c) => c.otherNumber))) {
    report.conversations++;
    const items = await gh.timeline(num, { sinceEpochMs: cursor });
    for (const i of items.sort((a, b) => Number(a.epochTime) - Number(b.epochTime))) {
      let transcript = '';
      if (i.itemType === 'Call' && i.callRecordingExists && i.callGroupId) {
        transcript = (await gh.transcript(i.callGroupId).catch(() => null))?.Transcript ?? '';
        if (!transcript) pending.push({ callGroupId: i.callGroupId, externalId: `gh:${i.id}`, until: Date.now() + 3 * 3600 * 1000 });
      }
      const r = ingestItem(i, { transcript });
      if (r.inserted) report.items++;
      if (r.newContact) report.newContacts.push(r.newContact);
      if (r.optOut) report.optOuts.push(r.optOut);
      if (r.optIn) report.optIns.push(r.optIn);
      if (r.consent) (report.consents ??= []).push(r.consent);
      if (r.flagged) (report.flagged ??= []).push(r.flagged);
      maxEpoch = Math.max(maxEpoch, Number(i.epochTime));
    }
  }
  kvSet('gh.sync.pendingTranscripts', pending);
  kvSet('gh.sync.cursorMs', maxEpoch);
  return report;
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
  const at = new Date(m.date_sent ?? m.date_created);
  const r = ingestItem({
    id: m.sid, itemType: Number(m.num_media) > 0 ? 'MMS' : 'SMS', direction: inbound ? 'Inbound' : 'Outbound',
    otherNumber: inbound ? m.from : m.to, body: m.body || (Number(m.num_media) > 0 ? '[picture]' : ''),
    epochTime: String(at.getTime()), timeStamp: at.toISOString(),
  }, { source: 'twilio' });
  if (r.inserted) report.items++;
  if (r.newContact) report.newContacts.push(r.newContact);
  if (r.optOut) report.optOuts.push(r.optOut);
  if (r.optIn) report.optIns.push(r.optIn);
  if (r.consent) (report.consents ??= []).push(r.consent);
  if (r.flagged) (report.flagged ??= []).push(r.flagged);
}

/** Reads new texts from whichever service is in use. */
export async function syncSms() {
  const { provider } = loadConfig().sms;
  const report = provider === 'twilio' ? await syncTwilio() : await syncGrasshopper();
  kvSet('worker.sms_sync', { state: 'ok', ...report });
  return report;
}
