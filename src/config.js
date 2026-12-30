// Settings. Defaults are here; whatever is saved from the dashboard's Settings page
// goes to data/config.json. Account credentials live in their own files in data/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Everything private (database, credentials, settings) is in this one folder.
export const DATA_DIR = path.resolve(process.env.CRM_DATA_DIR || path.join(ROOT, 'data'));
fs.mkdirSync(DATA_DIR, { recursive: true });

const inData = (f) => path.join(DATA_DIR, f);
export const paths = {
  db: inData('crm.sqlite'),
  userConfig: inData('config.json'),
  auth: inData('auth.json'),
  loginAudit: inData('login-audit.log'),
  wave: inData('wave.json'),
  email: inData('email.json'),
  twilio: inData('twilio.json'),
  ghProfile: inData('grasshopper-profile'),
  ghSnapshots: inData('grasshopper-snapshots'),
};

const defaults = {
  dashboardPort: 3600,
  // 127.0.0.1 = this computer only. Any other address needs a dashboard password first.
  dashboardHost: '127.0.0.1',
  // Quiet hours, daily caps and dashboard times use this. Starts as this computer's timezone.
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York',
  business: {
    name: '', // falls back to the business name in Wave
    shortName: '', // used in texts; falls back to name
    ownerName: '', // first name used in messages, e.g. "it's Sam with ..."
    phone: '',
    address: '', // postal address, shown at the bottom of emails
    country: 'US', // US or CA
    region: '', // default state/province for new Wave customers, e.g. OH
  },
  // No texts between these hours in `timezone` (US rule: only 8am-9pm the recipient's time).
  quietHours: { start: 21, end: 8 },
  sms: {
    provider: 'none', // none | twilio | grasshopper
    requireConsent: true,
    optOutFooter: 'Reply STOP to opt out.',
    minDelaySec: 25,
    maxDelaySec: 60,
    dailyCap: 150,
    syncMinutes: 2, // how often to pull new texts (0 = off)
    // Test mode: texts are prepared but never sent. Switched off in Settings.
    dryRun: true,
  },
  email: {
    requireConsent: false,
    footer: '', // blank = business name, address and an unsubscribe line
    minDelaySec: 4,
    maxDelaySec: 12,
    dailyCap: 400,
  },
  // Printed on estimates the CRM creates in Wave.
  estimates: {
    validDays: 30,
    terms: 'This estimate is valid for {{valid_days}} days from the date above. Pricing is based on the scope of work described. '
      + 'Additional work, or conditions that were not visible at the time of the estimate, may change the price and will be discussed with you before work begins.\n\n'
      + 'Payment is due upon completion unless otherwise agreed in writing.',
  },
  consent: {
    // Added to a text to ask for marketing-text permission. A YES reply then marks them as
    // agreeing, with the ask and the reply saved as proof. Keep "text YES" and "specials" in it.
    askLine: 'P.S. A few times a year we run specials for our customers. If you\'d like a heads-up when we do, just text YES or "I\'m interested" and I\'ll add you to the list. These go out as automated texts, msg & data rates may apply, reply STOP anytime.',
  },
  // Automatic follow-ups only go out between these hours. The rest is set in the dashboard.
  followUps: { hours: { start: 9, end: 17 } },
  grasshopper: {
    // "desktop" = attach to the installed Windows app; "web" = separate Edge profile
    mode: 'desktop',
    exePath: 'C:\\Program Files\\Grasshopper\\Grasshopper.exe',
    debugPort: 9333,
    url: 'https://webclient.ghuser.com/webclient/',
    browserChannel: 'msedge',
    headless: false,
    // Playwright selectors, calibrated against the desktop app (webclient.ghuser.com).
    // If Grasshopper changes its UI, recalibrate with `npm run gh:inspect`.
    selectors: {
      loggedInMarker: '#messages',
      conversationsTab: '#messages',
      conversationItem: '.conversation-item',
      newMessageButton: '#new-conversation-btn',
      recipientHeader: '.messages-right .conversation-details-header',
      recipientChip: '.addressee-name',
      chipRemove: '.ghicon-close-slim',
      recipientInput: '#new-conversation-type-contact',
      recipientConfirm: 'Enter',
      messageInput: '#message-compose-input',
      // The click handler is on the wrapper; clicking the inner icon is unreliable.
      sendButton: '.messages-right .send-message',
      threadBody: '#conversation-details-body-container',
    },
  },
};

function merge(base, over) {
  if (!over || typeof over !== 'object' || Array.isArray(over)) return over ?? base;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) {
    out[k] = base && typeof base[k] === 'object' && !Array.isArray(base[k]) ? merge(base[k], v) : v;
  }
  return out;
}

/** Wall-clock parts of `date` in `timeZone`. */
function zoned(date, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(date).map((p) => [p.type, Number(p.value)]));
  return parts;
}

/** Current hour (0-23) in the configured timezone. */
export function hourIn(timeZone, date = new Date()) {
  return zoned(date, timeZone).hour;
}

/** Start of "today" in `timeZone`, as an SQLite UTC timestamp ('YYYY-MM-DD HH:MM:SS'). */
export function dayStartUtc(timeZone, date = new Date()) {
  const z = zoned(date, timeZone);
  const offsetMs = Date.UTC(z.year, z.month - 1, z.day, z.hour, z.minute, z.second) - Math.floor(date.getTime() / 1000) * 1000;
  const midnight = new Date(Date.UTC(z.year, z.month - 1, z.day) - offsetMs);
  return midnight.toISOString().replace('T', ' ').slice(0, 19);
}

const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);

/** Writes a private JSON file in one step, so a crash can't leave half a file. */
export function writeJson(file, data) {
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(`${file}.tmp`, file);
}

export const loadConfig = () => merge(defaults, readJson(paths.userConfig) ?? {});

/** Saves some settings, leaving the others as they are. */
export function saveConfig(patch) {
  writeJson(paths.userConfig, merge(readJson(paths.userConfig) ?? {}, patch));
  return loadConfig();
}

// Connected accounts (null = not connected).
export const loadWave = () => readJson(paths.wave);
export const loadEmail = () => readJson(paths.email);
export const loadTwilio = () => readJson(paths.twilio);

export function requireWave() {
  const w = loadWave();
  if (!w) throw new Error('Wave is not connected. Connect it in Settings.');
  return w;
}

export const emailReady = () => !!loadEmail();
export function smsReady(cfg = loadConfig()) {
  return cfg.sms.provider === 'grasshopper' || (cfg.sms.provider === 'twilio' && !!loadTwilio());
}
