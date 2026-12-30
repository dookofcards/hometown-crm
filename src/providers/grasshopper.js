// Drives Grasshopper's UI. Two modes (config grasshopper.mode):
//  - "desktop": attach to the installed Windows app (Electron) over its remote
//    debugging port. Start it with `npm run gh:launch`. Uses your existing login.
//  - "web": drive webclient.grasshopper.com in a dedicated Edge profile
//    (log in once with `npm run gh:login`).
import { spawn, execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { loadConfig, paths } from '../config.js';
import { NotLoggedInError, NotConnectedError } from './errors.js';

let browser = null; // desktop mode
let context = null; // web mode
let page = null;

// ---------- desktop app ----------

const cdpUrl = () => `http://127.0.0.1:${loadConfig().grasshopper.debugPort}`;

export async function isDebugPortOpen() {
  try {
    const r = await fetch(`${cdpUrl()}/json/version`, { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch {
    return false;
  }
}

export function isAppRunning() {
  if (process.platform !== 'win32') throw new NotConnectedError('The Grasshopper app connection only works on Windows.');
  const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq Grasshopper.exe', '/NH'], { encoding: 'utf8' });
  return /Grasshopper\.exe/i.test(out);
}

export function quitApp() {
  execFileSync('taskkill', ['/IM', 'Grasshopper.exe', '/F'], { stdio: 'ignore' });
}

/** Start the desktop app with the debugging port enabled and wait for it. */
export async function launchApp() {
  const cfg = loadConfig().grasshopper;
  spawn(cfg.exePath, [`--remote-debugging-port=${cfg.debugPort}`, '--remote-debugging-address=127.0.0.1'], {
    detached: true, stdio: 'ignore',
  }).unref();
  for (let i = 0; i < 60; i++) {
    if (await isDebugPortOpen()) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new NotConnectedError('Grasshopper started but its debugging port never opened.');
}

async function desktopPage() {
  if (!(await isDebugPortOpen())) {
    if (isAppRunning()) {
      throw new NotConnectedError('Grasshopper is running without automation enabled. Run `npm run gh:launch` to restart it.');
    }
    await launchApp();
  }
  if (!browser?.isConnected()) {
    browser = await chromium.connectOverCDP(cdpUrl());
    browser.on('disconnected', () => { browser = null; page = null; });
  }
  // The app has a main window plus a tray popup that load the same site; use the biggest one.
  const candidates = browser.contexts().flatMap((c) => c.pages()).filter((p) => /^https:/.test(p.url()));
  if (!candidates.length) throw new NotConnectedError('Connected to Grasshopper but could not find its main window.');
  const sized = await Promise.all(candidates.map(async (p) => [p, await p.evaluate(() => innerWidth * innerHeight)]));
  return sized.sort((a, b) => b[1] - a[1])[0][0];
}

// ---------- web client ----------

export async function openContext({ headless } = {}) {
  const cfg = loadConfig().grasshopper;
  const context = await chromium.launchPersistentContext(paths.ghProfile, {
    // null/'' = Playwright's bundled Chromium (Linux servers); 'msedge' on Windows.
    channel: cfg.browserChannel || undefined,
    headless: headless ?? cfg.headless,
    viewport: { width: 1280, height: 900 },
  });
  // The web client must never be able to use a microphone or camera (no softphone).
  await context.clearPermissions();
  await context.grantPermissions([], { origin: new URL(cfg.url).origin });
  return context;
}

async function webPage() {
  if (!context) {
    context = await openContext();
    context.on('close', () => { context = null; page = null; });
  }
  const p = context.pages()[0] ?? (await context.newPage());
  if (!p.url().startsWith('http')) await p.goto(loadConfig().grasshopper.url, { waitUntil: 'domcontentloaded' });
  return p;
}

// ---------- shared ----------

export async function getPage() {
  if (page && !page.isClosed()) return page;
  page = loadConfig().grasshopper.mode === 'web' ? await webPage() : await desktopPage();
  return page;
}

/** Resolves when the inbox UI is visible; throws NotLoggedInError otherwise. */
export async function ensureLoggedIn() {
  const { selectors, mode } = loadConfig().grasshopper;
  const p = await getPage();
  try {
    await p.locator(selectors.loggedInMarker).first().waitFor({ state: 'visible', timeout: 20000 });
  } catch {
    throw new NotLoggedInError(mode === 'web'
      ? 'Grasshopper web client is not logged in (or selectors need calibrating). Stop the worker and run `npm run gh:login`.'
      : 'Grasshopper app is not showing the inbox (logged out, or selectors need calibrating). Check the app.');
  }
}

const tenDigits = (s) => {
  const d = String(s ?? '').replace(/\D/g, '');
  return d.length === 11 && d.startsWith('1') ? d.slice(1) : d;
};

/** The recipient tags in the To: line (saved contacts show a name; the number is in its title). */
async function recipientTags(p, s) {
  return p.locator(`${s.recipientHeader} ${s.recipientChip}`).evaluateAll((els) => els.map((e) => ({
    text: e.innerText.trim(),
    number: e.querySelector('[title]:not([title="Remove number"])')?.getAttribute('title') ?? e.innerText.trim(),
  })));
}

/** Removes any recipients left in the To: line (e.g. from an interrupted send). */
async function clearRecipients(p, s) {
  const remove = p.locator(`${s.recipientHeader} ${s.recipientChip} ${s.chipRemove}`);
  for (let i = 0; i < 20 && (await remove.count()); i++) await remove.first().click();
  if (await remove.count()) throw new Error('Could not clear old recipients from the To: line. Not sent.');
}

/** Throws unless the To: line holds exactly one recipient: this number. Ignores the suggestion dropdown. */
async function assertRecipient(p, s, national) {
  if (!s.recipientHeader) return;
  const tags = await recipientTags(p, s).catch(() => []);
  const want = tenDigits(national);
  if (tags.length !== 1 || tenDigits(tags[0].number) !== want) {
    const shown = tags.map((t) => (t.text === t.number ? t.text : `${t.text} ${t.number}`)).join(', ') || 'nobody';
    throw new Error(`Recipient check failed: To: shows ${shown}, expected ${national}. Not sent.`);
  }
}

export async function sendSms(to, body, { dryRun } = {}) {
  const cfg = loadConfig();
  if (dryRun !== undefined) cfg.sms.dryRun = dryRun;
  const s = cfg.grasshopper.selectors;
  await ensureLoggedIn();
  const p = await getPage();
  const national = to.replace(/^\+1/, '');

  if (s.conversationsTab) {
    await p.locator(s.conversationsTab).first().click();
    // The app auto-opens the newest thread once the list loads; let that happen
    // first so it can't replace our compose window mid-way.
    if (s.conversationItem) await p.locator(s.conversationItem).first().waitFor({ timeout: 15000 }).catch(() => {});
    await p.waitForTimeout(1500);
  }
  await p.locator(s.newMessageButton).first().click();
  const recipient = p.locator(s.recipientInput).first();
  await recipient.waitFor({ state: 'visible', timeout: 10000 });
  await clearRecipients(p, s);
  // A half-written message from an interrupted send must not ride along.
  await p.locator(s.messageInput).first().fill('').catch(() => {});
  await recipient.click();
  await recipient.pressSequentially(national, { delay: 30 });
  if (s.recipientConfirm) await recipient.press(s.recipientConfirm);
  await p.waitForTimeout(800);
  await assertRecipient(p, s, national);

  const input = p.locator(s.messageInput).first();
  await input.waitFor({ state: 'visible', timeout: 10000 });
  await input.click();
  // Shift+Enter keeps line breaks without sending.
  const lines = body.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (i) await p.keyboard.press('Shift+Enter');
    if (lines[i]) await p.keyboard.insertText(lines[i]);
  }

  // Last check before the point of no return: is the window still addressed to them?
  try {
    await assertRecipient(p, s, national);
  } catch (e) {
    await input.fill('').catch(() => {});
    throw e;
  }

  if (cfg.sms.dryRun) {
    await p.waitForTimeout(1500);
    await input.fill('');
    return { dryRun: true };
  }

  // The app ignores a Send click that lands right after typing, so give it a moment.
  // If the click is ignored, the compose box keeps the full text; only then is it
  // safe to click again. Once the box clears, the message is out.
  await p.waitForTimeout(1500);
  const firstLine = lines.find((l) => l.trim())?.trim().slice(0, 30);
  const composeCleared = (timeout) => p
    .waitForFunction((sel) => document.querySelector(sel)?.value === '', s.messageInput, { timeout })
    .then(() => true, () => false);
  let cleared = false;
  for (let attempt = 0; attempt < 3 && !cleared; attempt++) {
    if (attempt) {
      const stillFull = (await input.inputValue().catch(() => '')).trim() === body.trim();
      if (!stillFull) break;
      await assertRecipient(p, s, national);
    }
    await p.locator(s.sendButton).first().click();
    cleared = await composeCleared(5000);
  }
  try {
    if (!cleared) await composeCleared(10000).then((ok) => { if (!ok) throw new Error(); });
    const thread = s.threadBody ? p.locator(s.threadBody) : p;
    if (firstLine) await thread.getByText(firstLine, { exact: false }).last().waitFor({ timeout: 15000 });
  } catch {
    const err = new Error('Clicked Send but could not confirm the message in the thread; check Grasshopper manually');
    err.noRetry = true;
    throw err;
  }
  return { dryRun: false };
}

/** Release the UI. In desktop mode the app keeps running; we just drop the connection. */
export async function close() {
  if (context) await context.close().catch(() => {});
  context = null;
  browser = null;
  page = null;
}
