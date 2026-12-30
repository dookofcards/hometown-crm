// One shared master password for the dashboard. The password is stored only as
// a scrypt hash in data/auth.json; logins get a signed 30-day session cookie.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { paths } from './config.js';
import { business } from './business.js';

const COOKIE = 'crm_session';
const SESSION_DAYS = 30;

export function loadAuth() {
  return fs.existsSync(paths.auth) ? JSON.parse(fs.readFileSync(paths.auth, 'utf8')) : null;
}

export function setPassword(password) {
  if (!password || password.length < 10) throw new Error('Use at least 10 characters.');
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  // A new secret also signs everyone out of old sessions.
  const secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(paths.auth, JSON.stringify({ salt, hash, secret, changedAt: new Date().toISOString() }, null, 2));
}

export function checkPassword(password) {
  const a = loadAuth();
  if (!a) return false;
  const hash = crypto.scryptSync(String(password ?? ''), a.salt, 64);
  return crypto.timingSafeEqual(hash, Buffer.from(a.hash, 'hex'));
}

const sign = (value, secret) => crypto.createHmac('sha256', secret).update(value).digest('base64url');

function makeSession() {
  const { secret } = loadAuth();
  const expires = Date.now() + SESSION_DAYS * 86400000;
  const value = `${expires}.${crypto.randomBytes(9).toString('base64url')}`;
  return `${value}.${sign(value, secret)}`;
}

function validSession(token) {
  const a = loadAuth();
  if (!a || !token) return false;
  const i = token.lastIndexOf('.');
  const value = token.slice(0, i);
  const sig = token.slice(i + 1);
  const expected = sign(value, a.secret);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  return Number(value.split('.')[0]) > Date.now();
}

const cookieOf = (req) => Object.fromEntries((req.headers.cookie ?? '').split(';')
  .map((c) => c.trim().split('=')).filter(([k]) => k).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));

// Wrong passwords: 5 tries per 15 minutes per client address.
const attempts = new Map();
function tooManyAttempts(ip) {
  const now = Date.now();
  const recent = (attempts.get(ip) ?? []).filter((t) => now - t < 15 * 60000);
  attempts.set(ip, recent);
  return recent.length >= 5;
}

const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const title = () => escHtml(business().name || 'Hometown CRM');

const LOGIN_PAGE = (error = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Sign in · ${title()}</title>
<style>
  :root { --bg:#f6f6f4; --card:#fff; --ink:#1a1a18; --muted:#5c5b56; --line:#e7e6e2; --brand:#17784a; --brand-ink:#fff; --bad:#c43c2b }
  @media (prefers-color-scheme: dark) { :root { --bg:#0f0f0e; --card:#171716; --ink:#f2f2ee; --muted:#b0afa8; --line:#2a2a27; --brand:#2fa66a; --brand-ink:#06140c; --bad:#ef6b5a } }
  body { margin:0; min-height:100vh; display:grid; place-items:center; background:var(--bg); color:var(--ink); font:15px/1.5 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif; padding:16px; box-sizing:border-box }
  form { background:var(--card); border:1px solid var(--line); border-radius:16px; padding:28px; width:100%; max-width:360px; box-shadow:0 1px 2px rgba(0,0,0,.05),0 12px 32px rgba(0,0,0,.07) }
  .mark { width:40px; height:40px; border-radius:11px; background:var(--brand); color:var(--brand-ink); display:grid; place-items:center; margin-bottom:16px }
  h1 { font:600 20px/1.2 "Segoe UI Variable Display","Segoe UI",system-ui,sans-serif; margin:0 } p { color:var(--muted); margin:4px 0 18px; font-size:14px }
  input { width:100%; box-sizing:border-box; font:inherit; color:inherit; background:var(--bg); border:1px solid var(--line); border-radius:9px; padding:10px 12px; outline:none }
  input:focus { border-color:var(--brand); box-shadow:0 0 0 3px color-mix(in srgb, var(--brand) 20%, transparent) }
  button { margin-top:12px; width:100%; background:var(--brand); color:var(--brand-ink); border:0; border-radius:9px; padding:10px; font:600 15px/1.4 inherit; font-family:inherit; cursor:pointer }
  .err { color:var(--bad); font-size:13.5px; margin-top:12px }
</style></head><body>
<form method="post" action="/login">
<div class="mark"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10.5V20h16v-9.5M3 9l2-5h14l2 5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0zM10 20v-5h4v5"/></svg></div>
<h1>${title()}</h1><p>Sign in to continue</p>
<input type="password" name="password" placeholder="Password" aria-label="Password" autofocus autocomplete="current-password" required>
<button>Sign in</button>${error ? `<div class="err">${error}</div>` : ''}</form></body></html>`;

/** Appends to data/login-audit.log: time, result, client address, browser. */
function audit(req, result) {
  const ip = req.headers['cf-connecting-ip'] ?? req.socket.remoteAddress;
  const ua = String(req.headers['user-agent'] ?? '').replace(/\s+/g, ' ').slice(0, 160);
  fs.appendFileSync(paths.loginAudit, `${new Date().toISOString()}\t${result}\t${ip}\t${req.headers['cf-ipcountry'] ?? ''}\t${ua}\n`);
}

/** Signs this browser in. */
export function startSession(req, res) {
  const secure = req.headers['x-forwarded-proto'] === 'https' || req.secure;
  res.setHeader('Set-Cookie', `${COOKIE}=${makeSession()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure ? '; Secure' : ''}`);
}

const LOCAL_NAMES = ['localhost', '127.0.0.1', '[::1]'];

/**
 * No password yet: only a browser on this computer, opened at a local address. The Host
 * check stops a web page from reaching the CRM through a name that points at 127.0.0.1.
 */
function isLocalVisit(req) {
  const host = String(req.headers.host ?? '').replace(/:\d+$/, '').toLowerCase();
  const relayed = req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'];
  return LOCAL_NAMES.includes(host) && !relayed;
}

/** Express wiring: login/logout routes, then everything else requires a session (once a password is set). */
export function installAuth(app) {
  app.get('/login', (req, res) => (!loadAuth() ? res.redirect('/') : res.type('html').send(LOGIN_PAGE())));
  app.post('/login', express_urlencoded, (req, res) => {
    const ip = req.headers['cf-connecting-ip'] ?? req.socket.remoteAddress;
    if (tooManyAttempts(ip)) {
      audit(req, 'locked-out');
      return res.status(429).type('html').send(LOGIN_PAGE('Too many attempts. Try again in 15 minutes.'));
    }
    if (!checkPassword(req.body?.password)) {
      attempts.get(ip).push(Date.now());
      audit(req, 'wrong-password');
      return res.status(401).type('html').send(LOGIN_PAGE('Wrong password.'));
    }
    attempts.delete(ip);
    audit(req, 'signed-in');
    startSession(req, res);
    res.redirect('/');
  });
  app.post('/logout', (req, res) => {
    res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
    res.redirect('/login');
  });
  app.use((req, res, next) => {
    if (!loadAuth()) return isLocalVisit(req) ? next() : res.status(403).send('Set a password in Settings before opening the CRM from anywhere but this computer.');
    if (validSession(cookieOf(req)[COOKIE])) return next();
    if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Signed out. Reload the page to sign in.' });
    res.redirect('/login');
  });
}

// Minimal form-body parser (avoids another dependency).
function express_urlencoded(req, res, next) {
  let raw = '';
  req.on('data', (c) => { raw += c; if (raw.length > 10000) req.destroy(); });
  req.on('end', () => { req.body = Object.fromEntries(new URLSearchParams(raw)); next(); });
}
