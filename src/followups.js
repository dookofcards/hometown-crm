// Follow-ups on open Wave quotes and unpaid invoices: manual (one click from the
// dashboard) and automatic (off until switched on in the dashboard). Each step
// has its own message: quotes get warmer and more sales-y, invoices stay kind.
// Messages go as service messages (about a quote/invoice the customer got):
// opt-outs always apply; marketing consent isn't required.
import { db, kvGet, kvSet } from './db.js';
import { loadConfig, hourIn } from './config.js';
import { getContact, queueOne, createCampaign, launchCampaign, ineligibleReason } from './crm.js';
import { businessVars } from './business.js';

const DAY = 86400000;
const MISSED_AFTER = 2 * DAY;
const SIGN = '\n\n{{signature}}';

export const DEFAULT_SETTINGS = {
  quotes: {
    enabled: false, firstAfterDays: 3, againAfterDays: 4, max: 3, channel: 'auto',
    sms: [
      "Hi {{first_name|there}}, {{intro}}! Just checking in on the estimate I sent over {{sent_date}} for {{summary}} ({{total}}). Any questions I can answer? You can view and accept it here: {{link}}",
      "Hi {{first_name|there}}, {{intro}} again. I'd really love to earn your business! Is there anything we can do to make this work for you, whether that's the price, the timing, or adjusting the scope? Just let me know. Here's the estimate: {{link}}",
      "Hi {{first_name|there}}, one last check-in from {{business}}. Our schedule is filling up and I'd hate for you to miss a spot. If anything is holding you back, tell me and I'll do my best to make it right. {{link}}",
    ],
    emailSubjects: ['Following up on your estimate', 'Can we earn your business?', 'Still want a spot on our schedule?'],
    email: [
      'Hi {{first_name|there}},\n\nJust checking in on the estimate I sent over {{sent_date}} for {{summary}} ({{total}}). If you have any questions at all, I\'m happy to walk through it with you.\n\nYou can view and accept it here: {{link}}' + SIGN,
      'Hi {{first_name|there}},\n\nI\'d really love to earn your business. Is there anything we can do to make this work for you? Whether it\'s the price, the timing, or adjusting the scope, just let me know and I\'ll see what I can do.\n\nHere\'s the estimate again: {{link}}' + SIGN,
      'Hi {{first_name|there}},\n\nOne last check-in. Our schedule is filling up quickly and I\'d hate for you to miss a spot. If anything is holding you back, tell me and I\'ll do my best to make it right.\n\nYour estimate: {{link}}' + SIGN,
    ],
  },
  invoices: {
    enabled: false, firstAfterDays: 5, againAfterDays: 7, max: 3, channel: 'auto',
    sms: [
      "Hi {{first_name|there}}, {{intro}}. Thanks again for your business! Just a friendly reminder that invoice #{{number}} for {{amount_due}} is still open. You can pay online here: {{link}}",
      "Hi {{first_name|there}}, quick reminder from {{business}} that invoice #{{number}} ({{amount_due}}) is still outstanding. If there's any issue with the invoice or the work, please let me know and I'll make it right. Pay here: {{link}}",
      "Hi {{first_name|there}}, following up once more on invoice #{{number}} for {{amount_due}}. If you need another way to pay, just let me know. Pay here: {{link}} Thank you!",
    ],
    emailSubjects: ['Invoice #{{number}} from {{business_name}}', 'Reminder: invoice #{{number}}', 'Following up on invoice #{{number}}'],
    email: [
      'Hi {{first_name|there}},\n\nThank you again for your business! This is a friendly reminder that invoice #{{number}} for {{amount_due}} is still open.\n\nYou can pay online here: {{link}}' + SIGN,
      'Hi {{first_name|there}},\n\nJust a quick reminder that invoice #{{number}} ({{amount_due}}) is still outstanding. If there\'s any issue with the invoice or the work, please let me know and I\'ll make it right.\n\nPay online here: {{link}}' + SIGN,
      'Hi {{first_name|there}},\n\nFollowing up once more on invoice #{{number}} for {{amount_due}}. If you need another way to pay, just let me know.\n\nPay online here: {{link}}\n\nThank you!' + SIGN,
    ],
  },
};

/** Saved settings merged over the defaults. */
export function getSettings() {
  const saved = kvGet('followups.settings', {});
  return {
    quotes: { ...DEFAULT_SETTINGS.quotes, ...(saved.quotes ?? {}) },
    invoices: { ...DEFAULT_SETTINGS.invoices, ...(saved.invoices ?? {}) },
  };
}

export function saveSettings(patch) {
  const cur = getSettings();
  const clean = (s, d) => ({
    enabled: !!s.enabled,
    firstAfterDays: Math.max(1, Math.min(60, Number(s.firstAfterDays) || d.firstAfterDays)),
    againAfterDays: Math.max(1, Math.min(60, Number(s.againAfterDays) || d.againAfterDays)),
    max: Math.max(1, Math.min(3, Number(s.max) || d.max)),
    channel: ['auto', 'sms', 'email'].includes(s.channel) ? s.channel : 'auto',
    sms: (s.sms ?? d.sms).slice(0, 3).map(String),
    email: (s.email ?? d.email).slice(0, 3).map(String),
    emailSubjects: (s.emailSubjects ?? d.emailSubjects).slice(0, 3).map(String),
  });
  const next = {
    quotes: clean({ ...cur.quotes, ...(patch.quotes ?? {}) }, DEFAULT_SETTINGS.quotes),
    invoices: clean({ ...cur.invoices, ...(patch.invoices ?? {}) }, DEFAULT_SETTINGS.invoices),
  };
  kvSet('followups.settings', next);
  return next;
}

const money = (n) => `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function summary(d) {
  if (d.subhead) return d.subhead.replace(/^option\s*\d+\s*[:\-–]\s*/i, '');
  const first = (d.items || '').split(';')[0].trim().split(/(?<=\.)\s/)[0];
  if (!first) return 'the work we discussed';
  const s = first.replace(/\.$/, '');
  return s.length > 70 ? `${s.slice(0, 67).trimEnd()}…` : s.charAt(0).toLowerCase() + s.slice(1);
}

/** Other open quotes sent to the same contact around the same time (e.g. Option 1 / Option 2). */
function siblings(d) {
  if (d.kind !== 'estimate') return [d];
  const t = new Date(d.last_sent_at ?? d.doc_date).getTime();
  const all = db.prepare(`SELECT * FROM wave_docs WHERE kind = 'estimate' AND contact_id = ? AND status IN ('SENT','VIEWED')`).all(d.contact_id)
    .filter((x) => Math.abs(new Date(x.last_sent_at ?? x.doc_date).getTime() - t) < 2 * DAY);
  const ignored = new Set([...kvGet('wave.ignoreDocs', []), ...kvGet('wave.settledEstimates', [])]);
  const list = all.filter((x) => !ignored.has(x.id)).sort((a, b) => Number(a.number) - Number(b.number));
  return list.length ? list : [d];
}

function fill(tpl, d, contact) {
  const tz = loadConfig().timezone;
  const group = siblings(d);
  const multi = group.length > 1;
  const vars = {
    ...businessVars(),
    sent_date: new Date(d.last_sent_at ?? d.doc_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: tz }),
    summary: multi ? `your ${group.length === 2 ? 'two' : group.length} options` : summary(d),
    total: multi ? group.map((x) => money(x.total)).join(' or ') : money(d.total),
    amount_due: money(d.amount_due), number: d.number,
    link: multi ? '\n' + group.map((x, i) => `Option ${i + 1} - ${summary(x)} (${money(x.total)}): ${x.view_url ?? ''}`).join('\n') : (d.view_url ?? ''),
  };
  return tpl
    .replace(/\{\{\s*(\w+)\s*(?:\|([^}]*))?\}\}/g, (m, k, fb) => {
      if (k in vars) return vars[k];
      if (k === 'first_name') return contact.first_name || (fb ?? '').trim();
      if (k === 'name') return `${contact.first_name} ${contact.last_name}`.trim() || (fb ?? '').trim();
      return m;
    });
}

const isOpenDoc = (d) => (d.kind === 'estimate'
  ? ['SENT', 'VIEWED'].includes(d.status)
  : ['SENT', 'VIEWED', 'PARTIAL', 'OVERDUE', 'UNPAID'].includes(d.status) && d.amount_due > 0);

function channelFor(contact, pref) {
  const canSms = !ineligibleReason(contact, 'sms', undefined, 'service');
  const canEmail = !ineligibleReason(contact, 'email', undefined, 'service');
  if (pref === 'sms') return canSms ? 'sms' : null;
  if (pref === 'email') return canEmail ? 'email' : null;
  return canSms ? 'sms' : canEmail ? 'email' : null;
}

/** Why this doc can't get a follow-up right now (null = it can), plus timing info. */
function evaluate(d, s, now) {
  const ignored = new Set([...kvGet('wave.ignoreDocs', []), ...kvGet('wave.settledEstimates', [])]);
  if (ignored.has(d.id)) return { reason: 'ignored (test, settled, or hidden)' };
  if (!isOpenDoc(d)) return { reason: d.kind === 'estimate' ? 'not an open quote' : 'not an unpaid invoice' };
  if (!d.contact_id) return { reason: 'no matching contact' };
  const contact = getContact(d.contact_id);
  if (!contact) return { reason: 'no matching contact' };
  if (contact.tags.includes('lost')) return { reason: 'contact marked lost' };
  const prior = db.prepare('SELECT * FROM followups WHERE estimate_id = ? ORDER BY at').all(d.id);
  const sentAt = new Date(d.last_sent_at ?? d.doc_date).getTime();
  const lastFollowUp = prior.length ? new Date(prior.at(-1).at.replace(' ', 'T') + 'Z').getTime() : sentAt;
  // Anything we sent them ourselves since (a text, call or email by hand) also resets the clock.
  const ours = db.prepare(`SELECT max(at) at FROM activity WHERE contact_id = ? AND direction = 'out'`).get(d.contact_id)?.at;
  const lastTouch = Math.max(lastFollowUp, sentAt, ours ? new Date(ours).getTime() : 0);
  // They wrote back since our last touch: a person should answer, not a template.
  const replied = db.prepare(`SELECT 1 FROM activity WHERE contact_id = ? AND direction = 'in' AND at > ?`)
    .get(d.contact_id, new Date(lastTouch).toISOString());
  return { contact, prior, lastTouch, replied: !!replied, step: prior.length, nextAt: lastTouch + (prior.length ? s.againAfterDays : s.firstAfterDays) * DAY };
}

/** The message for the next follow-up on a doc (manual or automatic). */
export function composeFollowUp(docId, channelPref) {
  const d = db.prepare('SELECT * FROM wave_docs WHERE id = ?').get(docId);
  if (!d) throw new Error('Unknown estimate or invoice');
  const s = getSettings()[d.kind === 'estimate' ? 'quotes' : 'invoices'];
  const ev = evaluate(d, s, Date.now());
  if (ev.reason) throw new Error(`Can't follow up: ${ev.reason}`);
  const channel = channelFor(ev.contact, channelPref ?? s.channel);
  if (!channel) throw new Error(channelPref ? `This contact can't get ${channelPref === 'sms' ? 'texts' : 'email'}` : 'No way to reach them (no phone or email, they opted out, or texting and email are not set up)');
  const step = Math.min(ev.step, 2);
  return {
    doc_id: d.id, kind: d.kind, number: d.number, contact_id: d.contact_id, customer: `${ev.contact.first_name} ${ev.contact.last_name}`.trim() || d.customer_name,
    channel, step: ev.step + 1, previous: ev.step, replied: ev.replied, last_touch: new Date(ev.lastTouch).toISOString(),
    to: channel === 'sms' ? ev.contact.phone : ev.contact.email,
    subject: channel === 'email' ? fill(s.emailSubjects[step], d, ev.contact) : '',
    body: fill(channel === 'sms' ? s.sms[step] : s.email[step], d, ev.contact),
  };
}

/** Queues a follow-up message and records it (counts toward the automatic schedule). */
export function sendFollowUp({ docId, channel, subject = '', body }) {
  const draft = composeFollowUp(docId, channel);
  const text = body ?? draft.body;
  let messageId;
  if (draft.channel === 'sms') {
    const k = createCampaign({ name: `Follow-up ${draft.step} on ${draft.kind} #${draft.number} to ${draft.customer}`, channel: 'sms', body: text, purpose: 'service', contact_ids: [draft.contact_id] });
    launchCampaign(k.id);
    messageId = db.prepare('SELECT id FROM messages WHERE campaign_id = ?').get(k.id)?.id ?? null;
  } else {
    messageId = queueOne({ channel: 'email', contact_id: draft.contact_id, subject: subject || draft.subject, body: text }).message_id;
  }
  // Options sent together are followed up together.
  const d = db.prepare('SELECT * FROM wave_docs WHERE id = ?').get(draft.doc_id);
  for (const x of siblings(d)) {
    db.prepare('INSERT INTO followups (estimate_id, contact_id, message_id, channel) VALUES (?,?,?,?)').run(x.id, draft.contact_id, messageId, draft.channel);
  }
  return { ...draft, body: text, message_id: messageId };
}

/** Which open quotes / unpaid invoices are due an automatic follow-up, and why others aren't. */
export function planFollowUps(now = Date.now()) {
  const settings = getSettings();
  const docs = db.prepare(`SELECT * FROM wave_docs WHERE status NOT IN ('DRAFT','DELETED','PAID','ACCEPTED','CONVERTED','EXPIRED')`).all();
  const due = [], skipped = [];
  const covered = new Set();
  for (const d of docs.sort((a, b) => Number(a.number) - Number(b.number))) {
    if (covered.has(d.id)) continue;
    for (const x of siblings(d)) if (x.id !== d.id) covered.add(x.id);
    const s = settings[d.kind === 'estimate' ? 'quotes' : 'invoices'];
    const label = { doc_id: d.id, kind: d.kind, number: d.number, estimate: d.number, customer: d.customer_name, enabled: s.enabled };
    const ev = evaluate(d, s, now);
    if (ev.reason) { if (isOpenDoc(d)) skipped.push({ ...label, reason: ev.reason }); continue; }
    if (ev.step >= s.max) { skipped.push({ ...label, reason: `already followed up ${ev.step}x (max ${s.max})` }); continue; }
    if (ev.replied) { skipped.push({ ...label, reason: 'customer replied, answer them personally' }); continue; }
    if (now < ev.nextAt) { skipped.push({ ...label, reason: `next follow-up ${new Date(ev.nextAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: loadConfig().timezone })}` }); continue; }
    // Way past its window (e.g. the CRM was off): never send a stale catch-up automatically.
    if (now - ev.nextAt > MISSED_AFTER) { skipped.push({ ...label, missed: true, reason: `missed its window (was due ${new Date(ev.nextAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: loadConfig().timezone })}): won't auto-send, use Follow up if it still makes sense` }); continue; }
    try {
      const m = composeFollowUp(d.id);
      due.push({ ...label, ...m });
    } catch (e) {
      skipped.push({ ...label, reason: e.message.replace("Can't follow up: ", '') });
    }
  }
  return { due, skipped, settings };
}

/** Sends due automatic follow-ups for whichever kinds are switched on (business hours only). */
export function runFollowUps({ now = Date.now() } = {}) {
  const cfg = loadConfig();
  const h = hourIn(cfg.timezone, new Date(now));
  if (h < cfg.followUps.hours.start || h >= cfg.followUps.hours.end) return { queued: [], reason: 'outside business hours' };
  const queued = [];
  for (const f of planFollowUps(now).due.filter((x) => x.enabled)) {
    try { queued.push(sendFollowUp({ docId: f.doc_id })); } catch (e) { queued.push({ ...f, error: e.message }); }
  }
  return { queued };
}
