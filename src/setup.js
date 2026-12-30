// Everything behind the dashboard's Settings page: business details, connecting accounts,
// and what's left to set up. Passwords and tokens go in; they are never sent back out.
import fs from 'node:fs';
import { loadConfig, saveConfig, writeJson, paths, loadWave, loadEmail, loadTwilio, smsReady, emailReady } from './config.js';
import { business } from './business.js';
import { db, kvSet } from './db.js';
import { loadAuth } from './auth.js';
import { gql } from './providers/wave.js';
import { PRESETS, verifyEmail } from './providers/email.js';
import { listNumbers } from './providers/twilio.js';

const text = (v, max = 200) => String(v ?? '').trim().slice(0, max);

export function getSetup() {
  const cfg = loadConfig();
  const wave = loadWave(), email = loadEmail(), twilio = loadTwilio();
  return {
    business: { ...cfg.business, effectiveName: business(cfg).name },
    timezone: cfg.timezone,
    estimateTerms: cfg.estimates.terms,
    askLine: cfg.consent.askLine,
    emailFooter: cfg.email.footer,
    wave: wave && { businessName: wave.businessName },
    email: email && { user: email.user },
    twilio: twilio && { from: twilio.from },
    sms: { provider: cfg.sms.provider, dryRun: cfg.sms.dryRun, ready: smsReady(cfg),
      queued: db.prepare(`SELECT COUNT(*) n FROM messages WHERE channel = 'sms' AND status = 'queued'`).get().n },
    hasPassword: !!loadAuth(),
    // Texting and email are optional, so they don't hold up "done".
    done: { business: !!business(cfg).name && !!cfg.business.address, wave: !!wave, email: emailReady(), sms: smsReady(cfg) },
  };
}

export function saveBusiness(input) {
  const b = {};
  for (const k of ['name', 'shortName', 'ownerName', 'phone', 'address']) if (input[k] !== undefined) b[k] = text(input[k]);
  if (input.country !== undefined) {
    if (!['US', 'CA'].includes(input.country)) throw new Error('Country must be US or CA');
    b.country = input.country;
  }
  if (input.region !== undefined) {
    b.region = text(input.region).toUpperCase();
    if (b.region && !/^[A-Z]{2}$/.test(b.region)) throw new Error('Use the two-letter state or province code, e.g. OH');
  }
  const patch = { business: b };
  if (input.timezone) {
    try { new Intl.DateTimeFormat('en-US', { timeZone: input.timezone }); } catch { throw new Error('Unknown timezone'); }
    patch.timezone = input.timezone;
  }
  saveConfig(patch);
  return getSetup();
}

/** Wording the business can change. Blank puts back the standard text. */
export function saveWording(input) {
  const saved = fs.existsSync(paths.userConfig) ? JSON.parse(fs.readFileSync(paths.userConfig, 'utf8')) : {};
  const put = (group, key, value) => {
    if (value === undefined) return;
    saved[group] = { ...saved[group], [key]: text(value, 5000) };
    if (!saved[group][key]) delete saved[group][key];
  };
  put('estimates', 'terms', input.estimateTerms);
  put('consent', 'askLine', input.askLine);
  put('email', 'footer', input.emailFooter);
  if (saved.email?.footer && !/unsubscribe/i.test(saved.email.footer)) throw new Error('The email footer must tell people how to unsubscribe, e.g. "Reply UNSUBSCRIBE to stop receiving these emails."');
  writeJson(paths.userConfig, saved);
  return getSetup();
}

/** Connects Wave. With more than one business and none picked, returns { choose } instead. */
export async function connectWave({ token, businessId }) {
  const t = String(token ?? '').replace(/\s/g, '');
  if (t.length < 20) throw new Error('That does not look like a Wave token');
  const d = await gql('{ businesses(page: 1, pageSize: 50) { edges { node { id name isPersonal } } } }', {}, t);
  const list = d.businesses.edges.map((e) => e.node).filter((b) => !b.isPersonal);
  if (!list.length) throw new Error('No business found on this Wave account');
  const pick = businessId ? list.find((b) => b.id === businessId) : list.length === 1 ? list[0] : null;
  if (!pick) return { choose: list.map((b) => ({ id: b.id, name: b.name })) };
  writeJson(paths.wave, { token: t, businessId: pick.id, businessName: pick.name });
  kvSet('worker.wave_sync', { state: 'unknown' });
  return getSetup();
}

export async function connectEmail({ service, user, password, ...servers }) {
  const address = text(user).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw new Error('Enter your full email address');
  if (!password) throw new Error('Enter the app password');
  let hosts = PRESETS[service];
  if (!hosts) {
    hosts = { smtpHost: text(servers.smtpHost), smtpPort: Number(servers.smtpPort) || 465, imapHost: text(servers.imapHost), imapPort: Number(servers.imapPort) || 993 };
    if (!hosts.smtpHost || !hosts.imapHost) throw new Error('Enter the outgoing (SMTP) and incoming (IMAP) servers');
  }
  // App passwords are shown in groups with spaces; the spaces aren't part of them.
  const account = { user: address, password: PRESETS[service] ? String(password).replace(/\s/g, '') : String(password), ...hosts };
  await verifyEmail(account);
  writeJson(paths.email, account);
  kvSet('worker.email', { state: 'ok', at: Date.now() });
  kvSet('worker.email_sync', { state: 'unknown' });
  return getSetup();
}

/** Connects Twilio. With more than one texting number and none picked, returns { choose } instead. */
export async function connectTwilio({ accountSid, authToken, from }) {
  const account = { accountSid: text(accountSid), authToken: text(authToken) };
  if (!/^AC[0-9a-f]{32}$/i.test(account.accountSid)) throw new Error('The Account SID starts with AC and has 34 characters');
  if (!account.authToken) throw new Error('Enter the Auth Token');
  const numbers = await listNumbers(account);
  if (!numbers.length) throw new Error('This Twilio account has no number that can text. Buy one in Twilio first');
  const pick = from ? numbers.find((n) => n === from) : numbers.length === 1 ? numbers[0] : null;
  if (!pick) return { choose: numbers.map((n) => ({ id: n, name: n })) };
  writeJson(paths.twilio, { ...account, from: pick });
  return setSmsProvider('twilio');
}

/** Switching service always goes back to test mode, so nothing is sent by surprise. */
export function setSmsProvider(provider) {
  if (!['none', 'twilio', 'grasshopper'].includes(provider)) throw new Error('Unknown texting service');
  if (provider === 'twilio' && !loadTwilio()) throw new Error('Connect Twilio first');
  if (provider === 'grasshopper' && process.platform !== 'win32') throw new Error('Grasshopper texting only works on Windows');
  if (loadConfig().sms.provider !== provider) {
    saveConfig({ sms: { provider, dryRun: true } });
    kvSet('worker.sms', { state: 'unknown' });
    kvSet('worker.sms_sync', { state: 'unknown' });
  }
  return getSetup();
}

/** Turns test mode on or off. `discard` cancels texts that piled up while testing. */
export function setTestMode({ on, discard = false }) {
  if (discard) db.prepare(`UPDATE messages SET status = 'cancelled', error = 'written in test mode' WHERE channel = 'sms' AND status = 'queued'`).run();
  saveConfig({ sms: { dryRun: !!on } });
  kvSet('worker.sms', { state: 'unknown' });
  return getSetup();
}

export function disconnect(what) {
  if (!['wave', 'email', 'twilio'].includes(what)) throw new Error('Unknown account');
  fs.rmSync(paths[what], { force: true });
  if (what === 'twilio' && loadConfig().sms.provider === 'twilio') return setSmsProvider('none');
  return getSetup();
}
