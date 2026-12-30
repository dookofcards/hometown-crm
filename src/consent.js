// Marketing-text consent from replies, and opt-outs written in plain words.
//
// - A "YES" reply counts as written consent only when our latest text to that
//   number asked for it (see config consent.askLine). The ask and the reply are
//   saved as proof.
// - "Please stop texting me" etc. opts the number out right away (the law
//   counts any clear request, not just the STOP keyword); it's listed for review
//   so a misread can be undone. Softer replies ("not interested") are only
//   listed for review.
import { db, kvGet, kvSet } from './db.js';
import { loadConfig } from './config.js';
import { getContact, upsertContact, setOptOut } from './crm.js';

const YES_RE = /^\s*(yes|yeah|yep|yup|sure|y|ok(ay)?,? yes|absolutely|sign me up|add me|put me on (the|your) list|(i'?m|i am|im|very|definitely|super)\s+interested|interested)\b[\s\w!.,'’😀🙂😊👍-]{0,50}$/iu;
// Our message asked for marketing consent: a "reply YES" plus something promotional.
// e.g. "Reply YES", "text me yes", "respond with a simple yes", "just reply with YES".
const ASK_RE = /\b(reply|respond|text|answer)\s+(back\s+)?(me\s+|us\s+)?(with\s+)?(a\s+)?(simple\s+|quick\s+)?["“]?yes\b/i;
const ASK_TOPIC_RE = /\b(offers?|deals?|specials?|promotions?|promos?|discounts?|coupons?|giveaways?|half off|seasonal|booking opens|reminders?)\b|\d+%\s*off/i;

const STRONG_OPT_OUT = /\b(stop (texting|messaging|contacting|sending|txting)|(don'?t|do not|dont) (text|txt|message|contact|call) (me|us|this number)|remove (me|my number|this number)|take (me|my number) off|unsubscribe me|no more (texts|messages)|opt me out|lose my number|leave me alone)\b/i;
const SOFT_OPT_OUT = /\b(not interested|wrong number|no thanks|no thank you|who is this|didn'?t sign up|never signed up)\b/i;

/** The line to add to a text to ask for marketing consent. */
export const askLine = () => loadConfig().consent.askLine;

function lastOutboundBefore(phone, atIso) {
  const fromActivity = db.prepare(`SELECT body, at FROM activity WHERE address = ? AND direction = 'out' AND kind IN ('sms','mms') AND at < ?
                                   ORDER BY at DESC LIMIT 1`).get(phone, atIso);
  const fromCrm = db.prepare(`SELECT body, replace(sent_at, ' ', 'T') || '.000Z' at FROM messages WHERE channel = 'sms' AND status = 'sent' AND to_addr = ?
                              AND replace(sent_at, ' ', 'T') || '.000Z' < ? ORDER BY sent_at DESC LIMIT 1`).get(phone, atIso);
  return [fromActivity, fromCrm].filter(Boolean).sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
}

export const isConsentAsk = (body = '') => ASK_RE.test(body) && ASK_TOPIC_RE.test(body);

/** True if we've ever texted this number an offers question (we only ask once). */
export function alreadyAsked(phone) {
  if (!phone) return false;
  const ours = [
    ...db.prepare(`SELECT body FROM activity WHERE address = ? AND direction = 'out' AND kind IN ('sms','mms')`).all(phone),
    ...db.prepare(`SELECT body FROM messages WHERE channel = 'sms' AND to_addr = ? AND status IN ('queued','sending','sent')`).all(phone),
  ];
  return ours.some((m) => isConsentAsk(m.body));
}

/** Should the next text to this contact include the offers question? */
export const shouldAsk = (c) => !!c?.phone && !c.sms_consent && !c.sms_opt_out && !alreadyAsked(c.phone);

function review(item) {
  const list = kvGet('consent.review', []);
  list.unshift({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, ...item });
  kvSet('consent.review', list.slice(0, 200));
}

/**
 * Looks at one new inbound text (the STOP/START keywords are handled before this).
 * Returns { consent } when a YES granted consent, { optOut } / { flagged } for opt-out wording.
 */
export function handleInboundText({ phone, contactId, body, at }) {
  const text = String(body ?? '').trim();
  if (!text) return {};

  if (STRONG_OPT_OUT.test(text)) {
    setOptOut(phone, 'sms', true, { source: 'asked to stop in their own words', evidence: text });
    review({ kind: 'opted_out', contact_id: contactId, phone, body: text, at });
    return { optOut: phone };
  }
  if (SOFT_OPT_OUT.test(text) && text.length <= 160) {
    review({ kind: 'possible', contact_id: contactId, phone, body: text, at });
    return { flagged: phone };
  }

  if (contactId && YES_RE.test(text)) {
    const c = getContact(contactId);
    if (!c || c.sms_consent || c.sms_opt_out) return {};
    const ask = lastOutboundBefore(phone, at);
    if (!ask || !isConsentAsk(ask.body)) return {};
    // Only a reply within 30 days of the ask counts.
    if (new Date(at) - new Date(ask.at) > 30 * 86400000) return {};
    upsertContact({ id: contactId, sms_consent: true, sms_consent_source: 'replied YES by text to our offers request',
      consent_evidence: `We asked (${ask.at}): ${ask.body}\n\nThey replied (${at}): ${text}` });
    return { consent: phone };
  }
  return {};
}

export function reviewList() {
  return kvGet('consent.review', []).filter((x) => !x.done).map((x) => {
    const c = x.contact_id ? getContact(x.contact_id) : null;
    return { ...x, name: c ? `${c.first_name} ${c.last_name}`.trim() || c.company : '', opted_out: !!c?.sms_opt_out };
  });
}

/** keep = it was an opt-out (opt out if not already); undo = it wasn't (lift the opt-out). */
export function resolveReview(id, action) {
  const list = kvGet('consent.review', []);
  const item = list.find((x) => x.id === id);
  if (!item) throw new Error('Already handled');
  if (action === 'keep') {
    const c = item.contact_id ? getContact(item.contact_id) : null;
    if (!c?.sms_opt_out) setOptOut(item.phone, 'sms', true, { source: 'asked to stop in their own words (confirmed by you)', evidence: item.body });
  } else if (action === 'undo') {
    if (item.kind === 'opted_out') setOptOut(item.phone, 'sms', false, { source: 'you reviewed it: not an opt-out', evidence: item.body });
  } else throw new Error('action must be keep or undo');
  item.done = action;
  kvSet('consent.review', list);
  return { ok: true };
}
