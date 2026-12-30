// Texts through a Twilio number, using Twilio's REST API. The login is stored in data/twilio.json.
import { loadConfig, loadTwilio } from '../config.js';
import { NotConnectedError } from './errors.js';

const API = 'https://api.twilio.com';

// The delivery errors a small business is most likely to hit, in plain words.
const REASONS = {
  21211: 'that is not a valid phone number',
  21408: 'your Twilio account is not allowed to text that country',
  21610: 'this person replied STOP to your number',
  21614: 'that number cannot receive texts',
  30003: 'the phone is off or unreachable',
  30005: 'that number does not exist or is not in service',
  30006: 'that number is a landline or cannot receive texts',
  30007: 'the carrier filtered it as spam',
  30034: 'your number is not registered for business texting (A2P 10DLC). Finish the registration in Twilio',
};
export const reasonFor = (code, fallback = '') => REASONS[code] ?? (fallback || 'no reason given');

async function call(url, { account = loadTwilio(), form } = {}) {
  if (!account) throw new NotConnectedError('Twilio is not connected. Connect it in Settings.');
  const res = await fetch(url, {
    method: form ? 'POST' : 'GET',
    headers: { Authorization: `Basic ${Buffer.from(`${account.accountSid}:${account.authToken}`).toString('base64')}` },
    body: form ? new URLSearchParams(form) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  if (res.status === 401) throw new NotConnectedError('Twilio refused the login. Reconnect it in Settings.');
  const err = new Error(`Twilio: ${reasonFor(data.code, data.message || `error ${res.status}`)}`);
  err.status = res.status;
  err.code = data.code;
  throw err;
}

const base = (sid) => `${API}/2010-04-01/Accounts/${encodeURIComponent(sid)}`;

/** The account's numbers that can text. Also proves the login works. */
export async function listNumbers(account) {
  const d = await call(`${base(account.accountSid)}/IncomingPhoneNumbers.json?PageSize=100`, { account });
  return d.incoming_phone_numbers.filter((n) => n.capabilities?.sms).map((n) => n.phone_number);
}

export async function sendSms(to, body) {
  const account = loadTwilio();
  if (!account) throw new NotConnectedError('Twilio is not connected. Connect it in Settings.');
  if (loadConfig().sms.dryRun) return { dryRun: true };
  try {
    const m = await call(`${base(account.accountSid)}/Messages.json`, { account, form: { To: to, From: account.from, Body: body } });
    return { dryRun: false, id: m.sid };
  } catch (e) {
    // Only "too many requests" is certain to be unsent and worth retrying. Anything
    // unclear (timeout, server error) may have gone out, so never risk a double text.
    if (!(e instanceof NotConnectedError) && e.status !== 429) e.noRetry = true;
    if (e.noRetry && !(e.status < 500)) e.message = `${e.message}. It may have been sent; check Twilio before resending`;
    throw e;
  }
}

/** Every text to and from our number since a date (YYYY-MM-DD, UTC), oldest first. */
export async function listMessages(sinceDay) {
  const account = loadTwilio();
  const out = [];
  for (const side of ['To', 'From']) {
    const q = new URLSearchParams({ [side]: account.from, 'DateSent>': sinceDay, PageSize: '1000' });
    let url = `${base(account.accountSid)}/Messages.json?${q}`;
    while (url) {
      const d = await call(url, { account });
      out.push(...d.messages);
      url = d.next_page_uri ? API + d.next_page_uri : null;
    }
  }
  return out.sort((a, b) => new Date(a.date_sent ?? a.date_created) - new Date(b.date_sent ?? b.date_created));
}
