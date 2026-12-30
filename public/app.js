// Hometown CRM dashboard app (no framework). Pages render into #page from
// the URL hash; the contact view is a slide-over; dialogs use one modal.
'use strict';

// ---------------------------------------------------------------- utilities
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z"/>',
  pipeline: '<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="10" rx="1.5"/><rect x="17" y="4" width="4" height="6" rx="1.5"/>',
  money: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/>',
  contacts: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/>',
  campaigns: '<path d="M3 11v2a1 1 0 0 0 1 1h3l5 4V6L7 10H4a1 1 0 0 0-1 1z"/><path d="M16 8a5 5 0 0 1 0 8M19 5a9 9 0 0 1 0 14"/>',
  sent: '<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>',
  sms: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 21l1.9-5.4A8 8 0 1 1 21 12z"/>',
  mms: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-8 9"/>',
  email: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 6-10 7L2 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  check: '<path d="M20 6 9 17l-5-5"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  pin: '<path d="M12 21s-7-6.1-7-11a7 7 0 0 1 14 0c0 4.9-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
  building: '<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M9 7h.01M15 7h.01M9 11h.01M15 11h.01M9 15h.01M15 15h.01M10 21v-3h4v3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
  dollar: '<path d="M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>', external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  pause: '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>', play: '<path d="m7 4 13 8-13 8z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="16.5" rx="2"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  note: '<path d="M14.5 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8.5z"/><path d="M14 3v6h6M8 13h8M8 17h6"/>',
  pushpin: '<path d="M9 4h6l-1 5 3 3v2H7v-2l3-3zM12 14v7"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  ruler: '<path d="M3 17 17 3l4 4L7 21z"/><path d="m7 13 2 2M10 10l2 2M13 7l2 2"/>',
  box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  truck: '<path d="M2 6h12v10H2zM14 9h4l4 4v3h-8z"/><circle cx="6.5" cy="17.5" r="1.8"/><circle cx="17.5" cy="17.5" r="1.8"/>', send: '<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>',
};
const icon = (name, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] ?? ''}</svg>`;

let TZ = 'America/New_York';
// Filled in from /api/status.
let APP = { business: '', quiet: '', smsFrom: 'your texting number', emailFrom: 'your email address', sms: false, email: false };
const toDate = (s) => (s instanceof Date ? s : new Date(String(s).includes('T') ? s : String(s).replace(' ', 'T') + 'Z'));
const dayKey = (d) => d.toLocaleDateString('en-CA', { timeZone: TZ });
const fmtTime = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: TZ });
function fmtWhen(s) {
  if (!s) return '';
  const d = toDate(s); const now = new Date();
  if (dayKey(d) === dayKey(now)) return fmtTime(d);
  if (dayKey(d) === dayKey(new Date(now - 86400000))) return 'Yesterday';
  const sameYear = d.toLocaleDateString('en-US', { year: 'numeric', timeZone: TZ }) === now.toLocaleDateString('en-US', { year: 'numeric', timeZone: TZ });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }), timeZone: TZ });
}
const fmtFull = (s) => s ? toDate(s).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: TZ }) : '';
const fmtDate = (d) => d ? new Date(d.length === 10 ? d + 'T12:00:00Z' : d).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric', timeZone: TZ }) : '';
const fmtPhone = (p) => { const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(p ?? ''); return m ? `(${m[1]}) ${m[2]}-${m[3]}` : (p ?? ''); };
const usd = (n, cents = true) => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
const ago = (n) => n == null ? '' : n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
const splitTags = (s) => String(s ?? '').split(',').map((t) => t.trim()).filter(Boolean);
const displayName = (c) => `${c.first_name ?? ''} ${c.last_name ?? ''}`.trim() || c.company || fmtPhone(c.phone) || c.email || 'Unknown';
const msgText = (b, kind) => (!b || /^MMS Message\.\.\.$/.test(b)) && kind === 'mms' ? 'Picture message' : b;

const PALETTE = [['#e3f3e9', '#136b40'], ['#e7eefc', '#2f5fd0'], ['#fdf1dc', '#9a5b00'], ['#efeafc', '#6d4fd1'], ['#fbe9e6', '#b23a2a'], ['#e5f4f6', '#1b7380'], ['#f3ece4', '#7a5230']];
function avatar(name, cls = '') {
  const parts = String(name || '?').replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/);
  const ini = ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts.at(-1)[0] : '')).toUpperCase();
  let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const [bg, fg] = PALETTE[h % PALETTE.length];
  return `<span class="avatar ${cls}" style="background:${bg};color:${fg}">${esc(/^\d/.test(ini) ? '#' : ini)}</span>`;
}
const STAGE_LABEL = { lead: 'Lead', quoted: 'Quoted', booked: 'Booked', invoiced: 'Owes', paid: 'Paid', expired: 'Quote expired' };
const stagePill = (s) => s ? `<span class="pill ${esc(s)}">${STAGE_LABEL[s] ?? esc(s)}</span>` : '';
const kindIcon = (k) => `<span class="kind-ic ${esc(k)}">${icon(k === 'mms' ? 'mms' : k)}</span>`;
const KIND_LABEL = { sms: 'Text', mms: 'Picture', email: 'Email' };

// ---------------------------------------------------------------- API + feedback
async function api(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { 'content-type': 'application/json' }, body: opts.body && JSON.stringify(opts.body) });
  if (r.status === 401) { location.href = '/login'; throw new Error('signed out'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { toast(j.error || `Request failed (${r.status})`, 'error'); throw new Error(j.error); }
  return j;
}

/** Texting by hand: take the owner to the text they just wrote. True if it did. */
function goSendByHand(channel) {
  if (!APP.manual || channel !== 'sms') return false;
  closeContact(); toast('Text ready. Send it from your phone or app'); refreshStatus().catch(() => {});
  if (pageName() === 'sent') route(); else location.hash = 'sent';
  return true;
}

function toast(text, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = `${icon(kind === 'error' ? 'alert' : 'check')}<div>${esc(text)}</div>`;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), kind === 'error' ? 7000 : 3800);
}

const modal = {
  open(html, { wide = false } = {}) {
    $('#modal').className = `modal${wide ? ' wide' : ''}`;
    $('#modal').innerHTML = html;
    $('#modalWrap').classList.add('on');
    setTimeout(() => $('#modal [autofocus]')?.focus(), 30);
  },
  close() { $('#modalWrap').classList.remove('on'); $('#modal').innerHTML = ''; modal.onclose?.(); modal.onclose = null; },
};
$('#modalWrap').addEventListener('mousedown', (e) => { if (e.target.id === 'modalWrap') modal.close(); });
const modalHead = (title, sub = '') => `<div class="modal-h"><h3>${esc(title)}</h3>${sub ? `<span class="faint small">${esc(sub)}</span>` : ''}
  <button class="btn ghost sm icon" style="margin-left:auto" data-close aria-label="Close">${icon('x')}</button></div>`;
$('#modal').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) modal.close(); });

function confirmDialog(title, message, { ok = 'Confirm', danger = false } = {}) {
  return new Promise((resolve) => {
    modal.open(`${modalHead(title)}<div class="modal-b"><p class="muted" style="margin:0">${message}</p></div>
      <div class="modal-f"><button class="btn" data-close>Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" id="cOk" autofocus>${esc(ok)}</button></div>`);
    let done = false;
    modal.onclose = () => { if (!done) resolve(false); };
    $('#cOk').onclick = () => { done = true; modal.close(); resolve(true); };
  });
}

// ---------------------------------------------------------------- shell
const PAGES = {
  home: { title: 'Home', icon: 'home', render: renderHome },
  inbox: { title: 'Inbox', icon: 'inbox', render: renderInbox },
  schedule: { title: 'Schedule', icon: 'calendar', render: renderSchedule },
  pipeline: { title: 'Pipeline', icon: 'pipeline', render: renderPipeline },
  money: { title: 'Money', icon: 'money', render: renderMoney },
  contacts: { title: 'Contacts', icon: 'contacts', render: renderContacts },
  suppliers: { title: 'Suppliers', icon: 'truck', render: renderSuppliers },
  campaigns: { title: 'Campaigns', icon: 'campaigns', render: renderCampaigns },
  sent: { title: 'Sent', icon: 'sent', render: renderSent },
  settings: { title: 'Settings', icon: 'shield', render: renderSettings },
};
const counts = { inbox: 0, money: '' };
const pageName = () => (location.hash.slice(1).split('?')[0] || 'home');

function renderNav() {
  const cur = pageName();
  const item = (k) => `<a href="#${k}" class="${cur === k ? 'on' : ''}">${icon(PAGES[k].icon)}<span>${PAGES[k].title}</span>${counts[k] ? `<span class="count">${esc(counts[k])}</span>` : ''}</a>`;
  $('#nav').innerHTML = ['home', 'inbox', 'schedule', 'pipeline', 'money', 'contacts', 'suppliers'].map(item).join('')
    + '<div class="nav-label">Outreach</div>' + ['campaigns', 'sent'].map(item).join('')
    + '<div class="nav-label">Setup</div>' + item('settings');
}

function setTop(title, sub = '', actions = '') {
  $('#title').textContent = title; $('#subtitle').textContent = sub; $('#pageActions').innerHTML = actions;
  document.title = `${title} · ${APP.business || 'Hometown CRM'}`;
}

let renderToken = 0;
async function route() {
  const name = PAGES[pageName()] ? pageName() : 'home';
  renderNav();
  $('#sidebar').classList.remove('on');
  const token = ++renderToken;
  setTop(PAGES[name].title);
  $('#page').innerHTML = '<div class="empty">Loading…</div>';
  try { await PAGES[name].render(token); } catch (e) { if (token === renderToken) $('#page').innerHTML = `<div class="empty">${icon('alert')}<div>Couldn't load this page.</div></div>`; console.error(e); }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
window.addEventListener('scroll', () => $('#topbar').classList.toggle('scrolled', window.scrollY > 4));
$('#menuBtn').onclick = () => $('#sidebar').classList.toggle('on');

const howTexts = () => (APP.manual ? 'It waits on the Sent page for you to send from your own phone or app.' : `Goes out within a minute or two (${APP.quiet} only).`);
async function refreshStatus() {
  const s = await api('/api/status');
  if (s.timezone) TZ = s.timezone;
  const clock = (h) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;
  APP = { business: s.business, sms: s.sms.state !== 'not_configured', email: s.email.state !== 'not_configured',
    manual: s.sms_provider === 'manual', smsFrom: s.sms_provider === 'manual' ? 'your own phone or app' : 'your Twilio number', emailFrom: 'your email address',
    quiet: `${clock(s.quiet_hours.end)}–${clock(s.quiet_hours.start)}`, test: s.sms_dry_run };
  $('#brandName').textContent = s.business || 'Hometown CRM';
  $('#logout').hidden = !s.has_password;
  if (counts.sent !== (s.texts_to_send || '')) { counts.sent = s.texts_to_send || ''; renderNav(); }
  const st = (x) => ({ ok: 'ok', dry_run: 'warn', not_configured: '', manual: 'ok', not_connected: 'bad', not_authorized: 'bad', error: 'bad' }[x?.state] ?? '');
  const words = { not_authorized: 'not set up', not_configured: 'not set up', not_connected: 'disconnected', manual: 'by hand', dry_run: 'test mode', error: 'error', unknown: '…' };
  const line = (label, x, when = true) => `<div title="${esc(x?.error ?? '')}"><span class="dot ${st(x)}"></span>${label}<span class="when">${x?.state === 'ok' ? (when && x.at ? fmtWhen(new Date(x.at).toISOString()) : 'ok') : esc(words[x?.state] ?? x?.state ?? '…')}</span></div>`;
  $('#health').innerHTML = `<div><span class="dot ${s.worker_running ? 'ok' : 'bad'}"></span>Sender<span class="when">${s.worker_running ? 'running' : 'stopped'}</span></div>`
    + line('Texting', s.sms_sync.state === 'ok' && s.sms_dry_run ? { state: 'dry_run' } : s.sms_sync) + line('Email', s.email.state === 'ok' ? s.email_sync : s.email) + line('Wave', s.wave_sync)
    + `<div class="faint small" style="padding-top:2px">Today: ${s.sent_today.sms ?? 0} texts · ${s.sent_today.email ?? 0} emails</div>`;
  return s;
}
async function refreshCounts() {
  const [reply, money] = await Promise.all([api('/api/needs-reply?days=30'), api('/api/money')]);
  counts.inbox = reply.length || '';
  counts.money = money.owed.length || '';
  renderNav();
}

async function loadTags() {
  const tags = await api('/api/tags');
  $('#taglist').innerHTML = tags.map((t) => `<option value="${esc(t.tag)}">`).join('');
  return tags;
}

// ---------------------------------------------------------------- home
async function renderHome(token) {
  const [setup, money, reply, pipe, feed, optReview, sched] = await Promise.all([api('/api/setup'), api('/api/money'), api('/api/needs-reply?days=30'), api('/api/pipeline'), api('/api/inbox?limit=8'), api('/api/consent/review'), api('/api/schedule')]);
  const weekAhead = new Date(ymdUTC(sched.today).getTime() + 7 * 86400000).toISOString().slice(0, 10);
  const soon = [...sched.overdue, ...sched.this_week, ...sched.next_week].filter((j) => j.date <= weekAhead);
  if (token !== renderToken) return;
  const hour = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: TZ }));
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  setTop(hello, new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', timeZone: TZ }),
    `<button class="btn primary" data-new-est>${icon('plus')}New estimate</button>`);
  const sum = (arr) => arr.reduce((s, c) => s + c.value, 0);
  const kpi = (k, ic, v, s, href) => `<div class="card kpi ${href ? 'link' : ''}" ${href ? `data-href="${href}"` : ''}><div class="k">${icon(ic)}${k}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;

  const attention = [
    ...reply.map((a) => ({ cid: a.contact_id, kind: a.kind, who: a.contact_name || a.company || fmtPhone(a.address), what: msgText(a.body, a.kind), when: a.at, tag: 'Waiting on you' })),
    ...money.owed.map((d) => ({ cid: d.contact_id, kind: 'money', who: d.contact_name || d.customer_name, what: `Invoice #${d.number}: ${usd(d.amount_due)} ${d.days_overdue ? `${d.days_overdue} days overdue` : `unpaid, sent ${ago(d.days_since_sent)}`}`, when: d.last_sent_at ?? d.doc_date, tag: 'Owes you' })),
    ...money.open_quotes.filter((d) => !d.viewed && !d.expired).map((d) => ({ cid: d.contact_id, kind: 'file', who: d.contact_name || d.customer_name, what: `Estimate #${d.number} (${usd(d.total)}) not opened yet`, when: d.last_sent_at ?? d.doc_date, tag: 'Quote unopened' })),
  ];
  const stages = [['lead', 'Leads', '#9b9a93'], ['quoted', 'Quoted', 'var(--info)'], ['booked', 'Booked', 'var(--warn)'], ['invoiced', 'Owes', 'var(--danger)'], ['paid', 'Paid (60d)', 'var(--brand)']];
  const maxN = Math.max(1, ...stages.map(([k]) => pipe[k].length));

  $('#page').innerHTML = `${setupCard(setup)}
    <div class="kpis">
      ${kpi('Owed to you', 'dollar', usd(money.totals.owed, false), `${money.owed.length} unpaid invoice${money.owed.length === 1 ? '' : 's'}`, '#money')}
      ${kpi('To invoice', 'file', usd(money.totals.booked_not_invoiced, false), `${money.booked_not_invoiced.length} booked job${money.booked_not_invoiced.length === 1 ? '' : 's'}`, '#money')}
      ${kpi('Open quotes', 'clock', usd(money.totals.open_quotes, false), `${money.open_quotes.length} waiting on customers`, '#pipeline')}
      ${kpi('Waiting on you', 'inbox', String(reply.length), 'texts and emails', '#inbox')}
      ${kpi('Paid, last 30 days', 'check', usd(money.totals.invoiced_paid_last_30_days, false), 'invoiced work', '#money')}
    </div>
    ${optReview.length ? `<div class="card" style="margin-bottom:16px"><div class="card-h"><h2>Check these replies</h2><span class="meta">people who may be asking you to stop texting</span></div><div class="card-b flush">
      ${optReview.map((x) => `<div class="list-item"><span class="kind-ic">${icon('alert')}</span><div class="body"><div class="t"><a href="#" class="nm" data-cid="${x.contact_id ?? ''}">${esc(x.name || fmtPhone(x.phone))}</a>
        <span class="pill plain small">${x.kind === 'opted_out' ? 'Opted out automatically' : 'Maybe an opt-out'}</span><span class="when">${fmtWhen(x.at)}</span></div>
        <div class="muted">“${esc(x.body)}”</div>
        <div class="row" style="margin-top:6px">${x.kind === 'opted_out'
          ? `<button class="btn sm" data-optrev="${esc(x.id)}" data-a="keep">Right, keep them opted out</button><button class="btn ghost sm" data-optrev="${esc(x.id)}" data-a="undo">Not an opt-out, undo</button>`
          : `<button class="btn sm" data-optrev="${esc(x.id)}" data-a="keep">Opt them out</button><button class="btn ghost sm" data-optrev="${esc(x.id)}" data-a="undo">Not an opt-out</button>`}</div></div></div>`).join('')}
    </div></div>` : ''}
    <div class="grid g2">
      <div class="card"><div class="card-h"><h2>Needs attention</h2><span class="meta">${attention.length}</span></div>
        <div class="card-b flush">${attention.length ? attention.slice(0, 9).map((a) => `
          <div class="list-item" data-cid="${a.cid ?? ''}">${a.kind === 'money' ? `<span class="kind-ic email">${icon('dollar')}</span>` : a.kind === 'file' ? `<span class="kind-ic">${icon('file')}</span>` : kindIcon(a.kind)}
            <div class="body"><div class="t"><span class="nm">${esc(a.who)}</span><span class="pill plain small">${esc(a.tag)}</span><span class="when">${fmtWhen(a.when)}</span></div>
            <div class="muted clip2">${esc(a.what)}</div></div></div>`).join('') : `<div class="empty">${icon('check')}<div>You're all caught up.</div></div>`}</div></div>
      <div class="stack">
        <div class="card"><div class="card-h"><h2>Coming up</h2><span class="right"><a href="#schedule" class="small">Schedule ${icon('arrow')}</a></span></div>
          <div class="card-b flush">${soon.length ? soon.slice(0, 6).map((j) => jobRow(j, { late: sched.overdue.includes(j) })).join('') : `<div class="empty small">No jobs in the next 7 days.${sched.unscheduled.length ? ` ${sched.unscheduled.length} job${sched.unscheduled.length > 1 ? 's need' : ' needs'} a date.` : ''}</div>`}</div></div>
        <div class="card"><div class="card-h"><h2>Pipeline</h2><span class="right"><a href="#pipeline" class="small">Open board ${icon('arrow')}</a></span></div>
          <div class="card-b">${stages.map(([k, label, color]) => `<div class="stagebar" data-href="#pipeline">
            <span class="small muted">${label}</span><div class="track"><div class="fill" style="width:${Math.round(pipe[k].length / maxN * 100)}%;background:${color}"></div></div>
            <span class="small nowrap"><b>${pipe[k].length}</b>${sum(pipe[k]) ? ` <span class="faint">· ${usd(sum(pipe[k]), false)}</span>` : ''}</span></div>`).join('')}</div></div>
        <div class="card"><div class="card-h"><h2>Recent activity</h2><span class="right"><a href="#inbox" class="small">Inbox ${icon('arrow')}</a></span></div>
          <div class="card-b flush">${feed.map((a) => `<div class="list-item" data-cid="${a.contact_id}">${kindIcon(a.kind)}
            <div class="body"><div class="t"><span class="nm clip1">${esc(a.contact_name || a.company || fmtPhone(a.address))}</span><span class="when">${fmtWhen(a.at)}</span></div>
            <div class="muted small clip1">${esc(msgText(a.body, a.kind))}</div></div></div>`).join('') || '<div class="empty">Nothing yet.</div>'}</div></div>
      </div>
    </div>`;
}

// ---------------------------------------------------------------- inbox
let inboxFilter = 'waiting';
async function renderInbox(token) {
  const kinds = { all: '', texts: 'sms,mms', emails: 'email' };
  const [reply, items] = await Promise.all([api('/api/needs-reply?days=30'),
    inboxFilter === 'waiting' ? Promise.resolve([]) : api(`/api/inbox?limit=200${kinds[inboxFilter] ? '&kinds=' + kinds[inboxFilter] : ''}`)]);
  if (token !== renderToken) return;
  setTop('Inbox', APP.manual ? 'Email replies show up within 5 minutes. Log texts you get from the customer\'s page.' : 'New texts show up within 2 minutes, email replies within 5.');
  const list = inboxFilter === 'waiting' ? reply : items;
  const chip = (k, label, n) => `<button class="chip ${inboxFilter === k ? 'on' : ''}" data-ifilter="${k}">${label}${n != null ? ` <span class="n">${n}</span>` : ''}</button>`;
  $('#page').innerHTML = `
    <div class="chips" style="margin-bottom:14px">${chip('waiting', 'Waiting on you', reply.length)}${chip('all', 'Everything')}${chip('texts', 'Texts')}${chip('emails', 'Emails')}</div>
    <div class="card"><div class="card-b flush">${list.length ? list.map((a) => `
      <div class="list-item" data-cid="${a.contact_id}">${kindIcon(a.kind)}
        <div class="body"><div class="t"><span class="nm">${esc(a.contact_name || a.company || fmtPhone(a.address))}</span>
          <span class="faint small">${KIND_LABEL[a.kind] ?? ''}${a.waiting > 1 ? ` · ${a.waiting} messages` : ''}</span><span class="when">${fmtWhen(a.at)}</span></div>
          <div class="muted clip2">${esc(msgText(a.body, a.kind))}</div></div></div>`).join('')
      : `<div class="empty">${icon('check')}<div>${inboxFilter === 'waiting' ? "Nobody's waiting on a reply." : 'Nothing here yet.'}</div></div>`}</div></div>`;
  $('#page').onclick = (e) => { const f = e.target.closest('[data-ifilter]'); if (f) { inboxFilter = f.dataset.ifilter; route(); } };
}

// ---------------------------------------------------------------- pipeline
async function renderPipeline(token) {
  const pipe = await api('/api/pipeline');
  if (token !== renderToken) return;
  const cols = [['lead', 'Leads'], ['quoted', 'Quoted'], ['booked', 'Booked'], ['invoiced', 'Owes'], ['paid', 'Paid · last 60 days']];
  const total = (k) => pipe[k].reduce((s, c) => s + c.value, 0);
  setTop('Pipeline', `${pipe.quoted.length + pipe.booked.length + pipe.invoiced.length} active jobs`, `<button class="btn primary" data-new-est>${icon('plus')}New estimate</button>`);
  $('#page').innerHTML = `<div class="board">${cols.map(([k, label]) => `
    <div class="col"><div class="col-h">${stagePill(k === 'paid' ? 'paid' : k)}<span class="n">${pipe[k].length}</span><span class="total money">${total(k) ? usd(total(k), false) : ''}</span></div>
      ${pipe[k].slice(0, 40).map((c) => `<div class="kcard" data-cid="${c.id}">
        <div class="top">${avatar(c.name)}<div style="min-width:0"><div class="nm clip1">${esc(c.name)}</div>${c.address ? `<div class="faint small clip1">${esc(c.address)}</div>` : ''}</div>${c.value ? `<span class="val">${usd(c.value, false)}</span>` : ''}</div>
        ${c.last ? `<div class="last clip2">${esc(c.last)}</div>` : ''}<div class="when">${fmtWhen(c.last_at)}</div></div>`).join('')
        || `<div class="empty small">None</div>`}
      ${pipe[k].length > 40 ? `<div class="more-row">+${pipe[k].length - 40} more in Contacts</div>` : ''}
    </div>`).join('')}</div>
    <p class="faint small" style="margin-top:10px">Stages come from Wave: an estimate sent = Quoted, accepted = Booked, invoiced and unpaid = Owes. Leads are contacts tagged lead without an estimate yet.</p>`;
}

// ---------------------------------------------------------------- money
async function renderMoney(token) {
  const [m, fu, allJobs] = await Promise.all([api('/api/money'), api('/api/followups'), api('/api/jobs?status=all')]);
  const jobFor = new Map(allJobs.filter((j) => j.estimate_id).map((j) => [j.estimate_id, j]));
  if (token !== renderToken) return;
  setTop('Money', 'Synced from Wave every 15 minutes', `<button class="btn" data-fu-settings>${icon('clock')}Auto follow-ups</button><button class="btn primary" data-new-est>${icon('plus')}New estimate</button>`);
  const who = (d) => d.contact_id ? `<a href="#" data-cid="${d.contact_id}">${esc(d.contact_name || d.customer_name)}</a>` : esc(d.customer_name);
  const view = (d) => d.view_url ? `<a class="btn ghost sm" href="${esc(d.view_url)}" target="_blank" rel="noopener">${icon('external')}Wave</a>` : '';
  const kpi = (k, ic, v, s) => `<div class="card kpi"><div class="k">${icon(ic)}${k}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
  $('#page').innerHTML = `
    <div class="kpis" style="grid-template-columns:repeat(4,minmax(0,1fr))">
      ${kpi('Owed to you', 'dollar', usd(m.totals.owed), `${m.owed.length} unpaid invoice${m.owed.length === 1 ? '' : 's'}`)}
      ${kpi('Accepted, not invoiced', 'file', usd(m.totals.booked_not_invoiced), `${m.booked_not_invoiced.length} jobs to do or bill`)}
      ${kpi('Open quotes', 'clock', usd(m.totals.open_quotes), `${m.open_quotes.length} waiting on customers`)}
      ${kpi('Paid, last 30 days', 'check', usd(m.totals.invoiced_paid_last_30_days), 'invoices dated in the last 30 days')}
    </div>
    <div class="stack">
      <div class="card"><div class="card-h"><h2>Unpaid invoices</h2><span class="meta">${m.owed.length}</span></div><div class="card-b flush table-wrap"><table class="table">
        <thead><tr><th>Customer</th><th>Invoice</th><th class="num">Due</th><th>Status</th><th>Sent</th><th></th></tr></thead><tbody>
        ${m.owed.map((d) => `<tr><td>${who(d)}</td><td>#${esc(d.number)} <span class="faint">· ${usd(d.total)}</span></td>
          <td class="num"><b>${usd(d.amount_due)}</b>${d.days_overdue ? `<div class="bad small">${d.days_overdue}d overdue</div>` : ''}</td>
          <td><span class="pill plain">${esc(d.status.toLowerCase())}</span></td><td class="muted">${ago(d.days_since_sent)}</td>
          <td class="nowrap" style="text-align:right"><button class="btn sm" data-fu="${esc(d.id)}">${icon('send')}Send reminder</button> <button class="btn sm" data-altpay="${esc(d.number)}" data-due="${d.amount_due}" data-who="${esc(d.contact_name || d.customer_name)}">Paid another way</button> ${view(d)}</td></tr>`).join('')
          || '<tr><td colspan="6" class="empty">Nothing owed.</td></tr>'}</tbody></table></div></div>

      <div class="card"><div class="card-h"><h2>Accepted, not invoiced</h2><span class="meta">work to do or bill</span></div><div class="card-b flush table-wrap"><table class="table">
        <thead><tr><th>Customer</th><th>Estimate</th><th class="num">Total</th><th>Accepted</th><th class="hide-sm">Work</th><th></th></tr></thead><tbody>
        ${m.booked_not_invoiced.slice().reverse().map((d) => `<tr class="${d.days_since_accepted > 60 ? 'dim' : ''}"><td>${who(d)}</td><td>#${esc(d.number)}<div class="faint small">${fmtDate(d.doc_date)}</div></td>
          <td class="num">${usd(d.total)}</td><td class="muted">${ago(d.days_since_accepted)}</td><td class="hide-sm muted small"><div class="clip2" style="max-width:360px">${esc(d.items)}</div></td>
          <td class="nowrap" style="text-align:right">${jobFor.get(d.id) ? `<a href="#" class="has on" data-job="${jobFor.get(d.id).id}">${icon('calendar')}${jobFor.get(d.id).status === 'done' ? 'Done' : jobFor.get(d.id).date ? fmtDate(jobFor.get(d.id).date) : 'No date'}</a>` : d.contact_id ? `<button class="btn sm" data-job-est="${esc(d.id)}">${icon('calendar')}Schedule</button>`: ''} ${d.draft_invoice ? `<span class="pill paid">Draft #${esc(d.draft_invoice)} ready</span>` : `<button class="btn sm" data-draft="${esc(d.number)}">Draft invoice</button>`} ${view(d)}</td></tr>`).join('')
          || '<tr><td colspan="6" class="empty">Nothing waiting.</td></tr>'}</tbody></table></div></div>

      <div class="card"><div class="card-h"><h2>Open quotes</h2><span class="meta">open, or expired in the last 45 days</span></div><div class="card-b flush table-wrap"><table class="table">
        <thead><tr><th>Customer</th><th>Estimate</th><th class="num">Total</th><th>Sent</th><th>Opened</th><th></th></tr></thead><tbody>
        ${m.open_quotes.map((d) => `<tr><td>${who(d)}</td><td>#${esc(d.number)}${d.subhead ? `<div class="faint small">${esc(d.subhead)}</div>` : ''}${d.expired ? '<div class="warn small">expired in Wave</div>' : ''}</td>
          <td class="num">${usd(d.total)}</td><td class="muted">${ago(d.days_since_sent)}</td>
          <td>${d.viewed ? `<span class="ok">${fmtWhen(d.last_viewed_at)}</span>` : '<span class="warn">not yet</span>'}${d.followups ? `<div class="faint small">${d.followups} follow-up${d.followups > 1 ? 's' : ''}</div>` : ''}</td>
          <td class="nowrap" style="text-align:right">${d.expired ? '' : `<button class="btn sm" data-fu="${esc(d.id)}">${icon('send')}Follow up</button> `}${view(d)} <button class="btn ghost sm" data-ignore="${esc(d.id)}" title="Leave out of totals and follow-ups (e.g. a test quote)">Ignore</button></td></tr>`).join('')
          || '<tr><td colspan="6" class="empty">No open quotes.</td></tr>'}</tbody></table></div></div>

      ${followUpsCard(fu)}
      ${m.drafts.length ? `<p class="faint small">${m.drafts.length} draft${m.drafts.length > 1 ? 's' : ''} in Wave aren't counted above. Faded rows were accepted over 60 days ago.</p>` : ''}
    </div>`;
}

$('#page').addEventListener('click', async (e) => {
  const draft = e.target.closest('[data-draft]');
  if (draft) {
    if (!(await confirmDialog('Create a draft invoice?', `A draft invoice is created in Wave from estimate #${esc(draft.dataset.draft)}, with the same line items. It is <b>not</b> sent to the customer.`, { ok: 'Create draft' }))) return;
    const r = await api('/api/wave/draft-invoice', { method: 'POST', body: { estimate: draft.dataset.draft } });
    toast(`Draft invoice #${r.invoice.invoiceNumber} (${usd(r.invoice.total.value)}) created in Wave`);
    if (r.invoice.warning) toast(r.invoice.warning, 'error');
    return route();
  }
  const ign = e.target.closest('[data-ignore]');
  if (ign) {
    if (!(await confirmDialog('Ignore this quote?', 'It will be left out of totals, stages and follow-ups in the CRM. Nothing changes in Wave.', { ok: 'Ignore quote' }))) return;
    await api('/api/wave/ignore', { method: 'POST', body: { id: ign.dataset.ignore } }); toast('Quote ignored'); return route();
  }
  const alt = e.target.closest('[data-altpay]');
  if (alt) return altPayment(alt.dataset.altpay, Number(alt.dataset.due), alt.dataset.who);
});

// ---------------------------------------------------------------- follow-ups (quotes + invoices)
const fuName = (x) => `${x.kind === 'invoice' ? 'invoice' : 'estimate'} #${esc(x.number)}`;

function followUpsCard(fu) {
  const st = (k, label) => `<span class="pill ${fu.settings[k].enabled ? 'paid' : 'plain'}">${label}: ${fu.settings[k].enabled ? 'auto on' : 'off'}</span>`;
  return `<div class="card"><div class="card-h"><h2>Follow-ups</h2><span class="meta">${st('quotes', 'Quotes')} ${st('invoices', 'Invoices')}</span>
      <button class="btn ghost sm" style="margin-left:auto" data-fu-settings>Settings</button></div><div class="card-b">
    ${fu.due.length ? `<p class="muted small" style="margin:0 0 8px">Due now${fu.due.some((x) => x.enabled) ? ' (the ones with auto on go out by themselves during business hours)' : ''}:</p>` + fu.due.map((x) => `<div class="event" style="margin-bottom:8px"><div style="min-width:0;flex:1">
        <div class="row"><div class="t">${esc(x.customer)} · ${fuName(x)} · follow-up ${x.step} by ${x.channel === 'sms' ? 'text' : 'email'}</div><span class="spacer"></span><button class="btn sm" data-fu="${esc(x.doc_id)}">${icon('send')}Review &amp; send</button></div>
        <pre>${esc((x.subject ? x.subject + '\n\n' : '') + x.body)}</pre></div></div>`).join('')
      : '<p class="muted" style="margin:0">Nothing is due a follow-up right now. Use "Follow up" or "Send reminder" above to send one any time.</p>'}
    ${fu.skipped.length ? `<details style="margin-top:8px"><summary class="small muted">${fu.skipped.length} not due yet</summary><div class="small muted" style="margin-top:6px">${fu.skipped.map((s) => `${fuName(s)} ${esc(s.customer)}: ${esc(s.reason)}`).join('<br>')}</div></details>` : ''}
  </div></div>`;
}

async function followUp(docId, channel) {
  const m = await api('/api/followups/compose', { method: 'POST', body: { doc_id: docId, channel } });
  const { contact: c } = await api('/api/contacts/' + m.contact_id);
  const canSms = APP.sms && c.phone && !c.sms_opt_out, canEmail = APP.email && c.email && !c.email_opt_out;
  const isInv = m.kind === 'invoice';
  modal.open(`${modalHead(isInv ? 'Send a payment reminder' : 'Follow up on quote', `${m.customer} · ${m.kind === 'invoice' ? 'Invoice' : 'Estimate'} #${m.number}`)}<div class="modal-b stack" style="gap:12px">
      <div class="row"><div class="seg" id="fuSeg">${canSms ? `<button class="${m.channel === 'sms' ? 'on' : ''}" data-ch="sms">Text</button>` : ''}${canEmail ? `<button class="${m.channel === 'email' ? 'on' : ''}" data-ch="email">Email</button>` : ''}</div>
        <span class="faint small">to ${esc(m.channel === 'sms' ? fmtPhone(m.to) : m.to)} · follow-up ${m.step}${m.previous ? ` (${m.previous} sent before)` : ''}</span></div>
      ${Date.now() - new Date(m.last_touch) < 2 * 86400000 ? `<div class="callout warn">${icon('alert')}<div>You last messaged ${esc(m.customer)} on ${fmtFull(m.last_touch)}. A follow-up this soon can feel pushy.</div></div>` : ''}
      ${m.replied ? `<div class="callout warn">${icon('alert')}<div>${esc(m.customer)} replied since your last message. Read their reply first; you may want to answer personally instead.</div></div>` : ''}
      ${m.channel === 'email' ? `<label class="field"><span>Subject</span><input class="input" id="fuSubj" value="${esc(m.subject)}"></label>` : ''}
      <label class="field"><span>Message</span><textarea class="input" id="fuBody" style="min-height:200px" autofocus>${esc(m.body)}</textarea></label>
      ${m.channel === 'sms' && !c.sms_consent ? `<div class="row">${askButton('fuBody')}<span class="faint small">They aren't signed up for offers yet. A YES reply signs them up, with proof.</span></div>` : ''}
      <p class="faint small" style="margin:0">${m.channel === 'sms' ? `${howTexts()} "Reply STOP to opt out." is added.` : 'Sent from your email address. Your business address and an unsubscribe line are added at the bottom.'} Edit the wording above as you like.</p></div>
    <div class="modal-f"><button class="btn" data-close>Cancel</button><button class="btn primary" id="fuGo">${icon('send')}Send ${m.channel === 'sms' ? 'text' : 'email'}</button></div>`, { wide: true });
  $('#fuSeg').onclick = (e) => { const b = e.target.closest('[data-ch]'); if (b && b.dataset.ch !== m.channel) followUp(docId, b.dataset.ch); };
  $('#fuGo').onclick = async () => {
    const btn = $('#fuGo'); btn.disabled = true; btn.textContent = 'Sending…';
    try {
      await api('/api/followups/send', { method: 'POST', body: { doc_id: docId, channel: m.channel, subject: $('#fuSubj')?.value, body: $('#fuBody').value } });
      modal.close(); if (goSendByHand(m.channel)) return;
      toast(`${isInv ? 'Reminder' : 'Follow-up'} ${m.channel === 'sms' ? 'text' : 'email'} queued to ${m.customer}`);
      if (current?.id === m.contact_id) openContact(m.contact_id, 'estimates');
      if (['money', 'home'].includes(pageName())) route();
    } catch { btn.disabled = false; btn.textContent = 'Send'; }
  };
}

async function followUpSettings() {
  const s = await api('/api/followups/settings');
  const steps = ['First', 'Second', 'Third'];
  const section = (k, title, blurb) => {
    const x = s[k];
    return `<div class="card" style="padding:14px"><div class="row"><h3 style="margin:0;font-size:15px">${title}</h3><span class="spacer"></span>
        <label class="check"><input type="checkbox" data-k="${k}" data-f="enabled" ${x.enabled ? 'checked' : ''}>Send automatically</label></div>
      <p class="faint small" style="margin:4px 0 12px">${blurb}</p>
      <div class="form-grid" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr))">
        <label class="field"><span>First after (days)</span><input class="input" type="number" min="1" max="60" data-k="${k}" data-f="firstAfterDays" value="${x.firstAfterDays}"></label>
        <label class="field"><span>Then every (days)</span><input class="input" type="number" min="1" max="60" data-k="${k}" data-f="againAfterDays" value="${x.againAfterDays}"></label>
        <label class="field"><span>At most</span><select class="input" data-k="${k}" data-f="max">${[1, 2, 3].map((n) => `<option ${x.max === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <label class="field"><span>Send by</span><select class="input" data-k="${k}" data-f="channel">${[['auto', 'Text, else email'], ['sms', 'Text only'], ['email', 'Email only']].map(([v, l]) => `<option value="${v}" ${x.channel === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <details style="margin-top:10px"><summary class="small muted">Edit the messages</summary><div class="stack" style="gap:10px;margin-top:10px">
        ${steps.map((label, i) => `<div><div class="small" style="font-weight:600;margin-bottom:4px">${label} follow-up</div>
          <label class="field"><span>Text</span><textarea class="input" data-k="${k}" data-arr="sms" data-i="${i}" style="min-height:80px">${esc(x.sms[i])}</textarea></label>
          <label class="field" style="margin-top:6px"><span>Email subject</span><input class="input" data-k="${k}" data-arr="emailSubjects" data-i="${i}" value="${esc(x.emailSubjects[i])}"></label>
          <label class="field" style="margin-top:6px"><span>Email</span><textarea class="input" data-k="${k}" data-arr="email" data-i="${i}" style="min-height:120px">${esc(x.email[i])}</textarea></label></div>`).join('')}
        <p class="faint small" style="margin:0">Fill-ins: {{first_name|there}}, {{summary}}, {{total}}, {{amount_due}}, {{number}}, {{sent_date}}, {{link}}</p></div></details></div>`;
  };
  modal.open(`${modalHead('Auto follow-ups')}<div class="modal-b stack" style="gap:12px">
      <p class="muted small" style="margin:0">When switched on, the CRM checks every hour between 9am and 5pm. It skips anyone who replied since your last message (answer them yourself), anyone marked lost, and anyone who opted out. Quotes that were accepted or invoices that were paid stop getting messages.</p>
      ${section('quotes', 'Open quotes', 'Sent estimates the customer hasn\'t accepted yet. Messages get warmer each time: check in, then "is there anything we can do to earn your business?", then a last call.')}
      ${section('invoices', 'Unpaid invoices', 'Friendly payment reminders. They stay kind and offer to fix any problem.')}</div>
    <div class="modal-f"><button class="btn ghost" id="fsReset">Reset messages</button><span class="spacer"></span><button class="btn" data-close>Cancel</button><button class="btn primary" id="fsGo">Save</button></div>`, { wide: true });
  const collect = () => {
    const out = { quotes: { ...s.quotes, sms: [...s.quotes.sms], email: [...s.quotes.email], emailSubjects: [...s.quotes.emailSubjects] },
      invoices: { ...s.invoices, sms: [...s.invoices.sms], email: [...s.invoices.email], emailSubjects: [...s.invoices.emailSubjects] } };
    $$('#modal [data-k]').forEach((el) => {
      const t = out[el.dataset.k];
      if (el.dataset.arr) t[el.dataset.arr][Number(el.dataset.i)] = el.value;
      else t[el.dataset.f] = el.type === 'checkbox' ? el.checked : ['channel'].includes(el.dataset.f) ? el.value : Number(el.value);
    });
    return out;
  };
  $('#fsReset').onclick = async () => {
    if (!(await confirmDialog('Reset the messages?', 'All follow-up wording goes back to the original. Your timing and on/off choices are kept.', { ok: 'Reset' }))) return followUpSettings();
    const out = collect();
    // null = use the default wording.
    await api('/api/followups/settings', { method: 'POST', body: { quotes: { ...out.quotes, sms: null, email: null, emailSubjects: null }, invoices: { ...out.invoices, sms: null, email: null, emailSubjects: null } } });
    toast('Messages reset to the defaults'); followUpSettings();
  };
  $('#fsGo').onclick = async () => {
    const out = collect();
    const turningOn = ['quotes', 'invoices'].filter((k) => out[k].enabled && !s[k].enabled);
    if (turningOn.length) {
      const plan = await api('/api/followups');
      const n = plan.due.filter((x) => turningOn.includes(x.kind === 'invoice' ? 'invoices' : 'quotes')).length;
      if (!(await confirmDialog('Turn on auto follow-ups?', `${n ? `<b>${n}</b> ${n === 1 ? 'message is' : 'messages are'} due right now and will go out within the hour (business hours only).` : 'Nothing is due right now; messages go out as quotes and invoices come due.'} You can turn this off any time.`, { ok: 'Turn on' }))) return followUpSettings();
    }
    await api('/api/followups/settings', { method: 'POST', body: out });
    modal.close(); toast('Follow-up settings saved');
    if (pageName() === 'money') route();
  };
}

function altPayment(invoice, due, who) {
  modal.open(`${modalHead('Record a payment', `Invoice #${invoice} · ${who}`)}<div class="modal-b stack" style="gap:12px">
    <div class="field"><span>How did they pay?</span><select class="input" id="apKind"><option value="alternate">Venmo, Zelle or another app (recorded as "Alternate payment")</option><option value="ach">ACH / bank transfer</option><option value="cash">Cash</option><option value="check">Check</option></select></div>
    <div class="form-grid"><label class="field"><span>Amount</span><input class="input" id="apAmt" type="number" step="0.01" min="0" value="${due}"></label>
      <label class="field"><span>Date received</span><input class="input" id="apDate" type="date" value="${new Date().toLocaleDateString('en-CA', { timeZone: TZ })}"></label></div>
    <p class="faint small" style="margin:0">Recorded in Wave and deposited to the bank account in Wave you use for payments like this. No receipt is emailed.</p></div>
    <div class="modal-f"><button class="btn" data-close>Cancel</button><button class="btn primary" id="apGo">Record payment</button></div>`);
  $('#apGo').onclick = async () => {
    $('#apGo').disabled = true;
    try {
      const r = await api('/api/wave/alternate-payment', { method: 'POST', body: { invoice, amount: Number($('#apAmt').value), date: $('#apDate').value, kind: $('#apKind').value } });
      modal.close(); toast(`Recorded ${usd(r.payment.amount)} on invoice #${r.invoice}`); route(); refreshCounts();
    } catch { $('#apGo').disabled = false; }
  };
}

// ---------------------------------------------------------------- contacts
// ---------------------------------------------------------------- consent proof
const CONSENT_SOURCES = ['Website quote form: ticked the offers box', 'Replied YES by text to our offers request', 'Agreed in writing (email, signed form or estimate)'];
/** A "how did they agree?" picker. Read it with consentSourceValue(prefix). */
const consentSourceField = (prefix, hidden = true) => `<div class="field" id="${prefix}Wrap" ${hidden ? 'hidden' : ''}><span>How did they agree? (saved as proof)</span>
  <select class="input" id="${prefix}Src"><option value="">Choose…</option>${CONSENT_SOURCES.map((x) => `<option>${esc(x)}</option>`).join('')}<option value="other">Something else (describe)</option></select>
  <input class="input" id="${prefix}Other" placeholder="e.g. emailed us on Oct 3 asking for seasonal offers" hidden style="margin-top:6px">
  <span class="faint small" style="margin-top:4px">Saying yes on a phone call isn't enough. It has to be in writing.</span></div>`;
function wireConsentSource(prefix) {
  $(`#${prefix}Src`).onchange = () => { $(`#${prefix}Other`).hidden = $(`#${prefix}Src`).value !== 'other'; };
}
function consentSourceValue(prefix) {
  const v = $(`#${prefix}Src`)?.value;
  const out = v === 'other' ? $(`#${prefix}Other`).value.trim() : v;
  if (!out) { toast('Say how they agreed. It is saved as proof of permission', 'error'); throw new Error('no consent source'); }
  return out;
}
let ASK_LINE = null;
const askLine = async () => (ASK_LINE ??= (await api('/api/consent/ask-line')).line);
/** "Ask for offers permission" button for a text box (only for people without marketing consent). */
const askButton = (id) => `<button class="btn ghost sm" type="button" data-ask="${id}" title="Adds a line asking them to reply YES. A YES is recorded as written permission, with proof.">${icon('plus')}Ask to text them offers</button>`;
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-ask]'); if (!b) return;
  const ta = document.getElementById(b.dataset.ask); if (!ta) return;
  const line = await askLine();
  if (!ta.value.includes(line)) ta.value = `${ta.value.trimEnd()}

${line}`;
  b.disabled = true; b.textContent = 'Asked';
});

const cstate = { q: '', tag: '', stage: '', hideUnknown: true, shown: 0 };
async function renderContacts(token) {
  const tags = await loadTags();
  if (token !== renderToken) return;
  setTop('Contacts', '', `<button class="btn" id="importBtn">${icon('upload')}<span class="hide-sm">Import</span></button>
    <button class="btn" id="consentBtn">${icon('shield')}<span class="hide-sm">Consent</span></button>
    <button class="btn primary" id="newContactBtn">${icon('plus')}New contact</button>`);
  $('#page').innerHTML = `
    <div class="row" style="margin-bottom:12px">
      <div style="position:relative;flex:1;min-width:220px;max-width:380px"><input class="input" id="cq" placeholder="Search name, phone, email, address, notes…" value="${esc(cstate.q)}" style="padding-left:32px">
        <span style="position:absolute;left:10px;top:9px;color:var(--text-3)">${icon('search')}</span></div>
      <select class="input" id="cstage" style="width:auto"><option value="">Any stage</option>${Object.entries(STAGE_LABEL).filter(([k]) => k !== 'lead').map(([k, v]) => `<option value="${k}" ${cstate.stage === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <select class="input" id="ctag" style="width:auto"><option value="">All tags</option>${tags.map((t) => `<option value="${esc(t.tag)}" ${cstate.tag === t.tag ? 'selected' : ''}>${esc(t.tag)} (${t.count})</option>`).join('')}</select>
      <label class="check small muted"><input type="checkbox" id="chide" ${cstate.hideUnknown ? 'checked' : ''}>Hide unknown callers</label>
      <span class="spacer"></span><span class="faint small" id="ctotal"></span>
    </div>
    <div class="card"><div class="card-b flush table-wrap"><table class="table"><thead><tr><th>Name</th><th>Stage</th><th>Phone</th><th class="hide-sm">Email</th><th class="hide-sm">Tags</th><th title="Permission to text / email">Consent</th></tr></thead><tbody id="ctable"></tbody></table></div></div>
    <div class="row" style="justify-content:center;margin-top:12px"><button class="btn" id="cmore" hidden>Load more</button></div>`;
  let t; $('#cq').oninput = () => { clearTimeout(t); t = setTimeout(() => { cstate.q = $('#cq').value; loadContactRows(); }, 200); };
  $('#cstage').onchange = () => { cstate.stage = $('#cstage').value; loadContactRows(); };
  $('#ctag').onchange = () => { cstate.tag = $('#ctag').value; loadContactRows(); };
  $('#chide').onchange = () => { cstate.hideUnknown = $('#chide').checked; loadContactRows(); };
  $('#cmore').onclick = () => loadContactRows(true);
  $('#newContactBtn').onclick = newContact; $('#importBtn').onclick = importCsv; $('#consentBtn').onclick = consentByTag;
  await loadContactRows();
}
async function loadContactRows(append = false) {
  if (!append) cstate.shown = 0;
  const qs = new URLSearchParams({ q: cstate.q, tag: cstate.tag, stage: cstate.stage, limit: 100, offset: cstate.shown });
  if (cstate.hideUnknown && cstate.tag !== 'call-only') qs.set('exclude_tag', 'call-only');
  const { total, contacts } = await api('/api/contacts?' + qs);
  const consent = (has, ok, out) => !has ? '<span class="faint">–</span>' : out ? '<span class="bad">opted out</span>' : ok ? `<span class="ok">${icon('check')}</span>` : '<span class="faint">no</span>';
  const rows = contacts.map((c) => `<tr class="click" data-cid="${c.id}">
    <td><div class="person">${avatar(displayName(c))}<div style="min-width:0"><div class="nm clip1">${esc(displayName(c))}</div><div class="sb clip1">${esc([c.company !== displayName(c) ? c.company : '', c.address].filter(Boolean).join(' · '))}</div></div></div></td>
    <td>${stagePill(c.stage)}</td><td class="nowrap">${esc(fmtPhone(c.phone))}</td><td class="hide-sm muted">${esc(c.email ?? '')}</td>
    <td class="hide-sm">${c.tags.filter((t) => !['twilio', 'manual', 'wave'].includes(t)).slice(0, 4).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</td>
    <td class="nowrap small">SMS ${consent(c.phone, c.sms_consent, c.sms_opt_out)} · Email ${consent(c.email, c.email_consent, c.email_opt_out)}</td></tr>`).join('');
  $('#ctable').innerHTML = append ? $('#ctable').innerHTML + rows : (rows || '<tr><td colspan="6" class="empty">No contacts match.</td></tr>');
  cstate.shown += contacts.length;
  $('#ctotal').textContent = `${total} contact${total === 1 ? '' : 's'}`;
  $('#cmore').hidden = cstate.shown >= total;
}

function newContact() {
  modal.open(`${modalHead('New contact')}<form id="ncForm"><div class="modal-b stack" style="gap:12px">
    <div class="form-grid"><label class="field"><span>First name</span><input class="input" name="first_name" autofocus></label><label class="field"><span>Last name</span><input class="input" name="last_name"></label>
      <label class="field"><span>Phone</span><input class="input" name="phone" inputmode="tel"></label><label class="field"><span>Email</span><input class="input" name="email" type="email"></label>
      <label class="field"><span>Company</span><input class="input" name="company"></label><label class="field"><span>Address</span><input class="input" name="address"></label></div>
    <label class="field"><span>Tags</span><input class="input" name="tags" list="taglist" placeholder="e.g. lead, repeat-customer"></label>
    <label class="field"><span>Notes</span><textarea class="input" name="notes"></textarea></label>
    <div class="row"><label class="check"><input type="checkbox" name="sms_consent" id="ncSms">Agreed to marketing texts</label><label class="check"><input type="checkbox" name="email_consent" id="ncEmail">Agreed to marketing emails</label></div>
    ${consentSourceField('nc')}
  </div><div class="modal-f"><button class="btn" type="button" data-close>Cancel</button><button class="btn primary">Save contact</button></div></form>`);
  wireConsentSource('nc');
  const showSrc = () => { $('#ncWrap').hidden = !$('#ncSms').checked && !$('#ncEmail').checked; };
  $('#ncSms').onchange = showSrc; $('#ncEmail').onchange = showSrc;
  $('#ncForm').onsubmit = async (e) => {
    e.preventDefault(); const f = new FormData(e.target); const body = {};
    if (f.get('sms_consent') || f.get('email_consent')) body.consent_source = consentSourceValue('nc');
    for (const k of ['first_name', 'last_name', 'phone', 'email', 'company', 'address', 'notes']) if (f.get(k)) body[k] = f.get(k);
    body.add_tags = splitTags(f.get('tags')); body.sms_consent = !!f.get('sms_consent'); body.email_consent = !!f.get('email_consent');
    const r = await api('/api/contacts', { method: 'POST', body });
    modal.close(); toast('Contact saved'); loadTags(); if (pageName() === 'contacts') loadContactRows(); openContact(r.id);
  };
}

function importCsv() {
  modal.open(`${modalHead('Import contacts from CSV')}<div class="modal-b stack" style="gap:12px">
    <p class="muted small" style="margin:0">Columns: first_name, last_name (or name), phone, email, company, address, tags (separated by ;), notes, sms_consent, email_consent. Existing contacts are matched by phone or email and updated.</p>
    <input class="input" type="file" id="csvFile" accept=".csv" style="padding:5px">
    <label class="field"><span>Add these tags to everyone</span><input class="input" id="csvTags" list="taglist"></label>
    <label class="check"><input type="checkbox" id="csvSms">Everyone in this file agreed to marketing texts</label>
    ${consentSourceField('csv')}
    <pre id="csvOut" class="muted small" style="white-space:pre-wrap;margin:0"></pre></div>
    <div class="modal-f"><button class="btn" data-close>Close</button><button class="btn primary" id="csvGo">Import</button></div>`);
  wireConsentSource('csv');
  $('#csvSms').onchange = () => { $('#csvWrap').hidden = !$('#csvSms').checked; };
  $('#csvGo').onclick = async () => {
    const file = $('#csvFile').files[0]; if (!file) return toast('Choose a CSV file first', 'error');
    const consent_source = $('#csvSms').checked ? consentSourceValue('csv') : undefined;
    const r = await api('/api/contacts/import', { method: 'POST', body: { csv: await file.text(), tags: splitTags($('#csvTags').value), sms_consent: $('#csvSms').checked || undefined, consent_source } });
    $('#csvOut').textContent = `Created ${r.created}, updated ${r.updated}.` + (r.errors.length ? `\n${r.errors.join('\n')}` : '');
    loadTags(); if (pageName() === 'contacts') loadContactRows();
  };
}

function consentByTag() {
  modal.open(`${modalHead('Consent by tag')}<div class="modal-b stack" style="gap:12px">
    <div class="callout warn">${icon('alert')}<div>Only mark a group if they actually agreed to receive <b>marketing</b> messages. Texting without consent can cost $500–$1,500 per text. Opted-out contacts are never changed.</div></div>
    <div class="form-grid"><label class="field"><span>Tag</span><input class="input" id="ctTag" list="taglist" placeholder="e.g. customer" autofocus></label>
      <label class="field"><span>Channel</span><select class="input" id="ctChan"><option value="sms">Texts</option><option value="email">Email</option></select></label></div>
    ${consentSourceField('ct', false)}</div>
    <div class="modal-f"><button class="btn danger" id="ctRevoke">Remove consent</button><span class="spacer"></span><button class="btn" data-close>Cancel</button><button class="btn primary" id="ctGive">Mark consented</button></div>`);
  const go = async (consent) => {
    const tag = $('#ctTag').value.trim(); if (!tag) return toast('Enter a tag', 'error');
    const source = consent ? consentSourceValue('ct') : 'removed by hand in the CRM (by tag)';
    const r = await api('/api/consent', { method: 'POST', body: { tag, channel: $('#ctChan').value, consent, source } });
    modal.close(); toast(`${r.updated} contacts updated`); if (pageName() === 'contacts') loadContactRows();
  };
  wireConsentSource('ct');
  $('#ctGive').onclick = () => go(true); $('#ctRevoke').onclick = () => go(false);
}

// ---------------------------------------------------------------- campaigns
async function renderCampaigns(token) {
  const list = await api('/api/campaigns');
  if (token !== renderToken) return;
  setTop('Campaigns', 'Text and email blasts', `<button class="btn primary" id="newCampBtn">${icon('plus')}New campaign</button>`);
  const st = { draft: 'plain', sending: 'quoted', paused: 'booked', done: 'paid', cancelled: 'expired' };
  $('#page').innerHTML = `<div class="card"><div class="card-b flush table-wrap"><table class="table">
    <thead><tr><th>Campaign</th><th>Audience</th><th>Status</th><th>Progress</th><th></th></tr></thead><tbody>
    ${list.map((c) => {
      const s = c.stats; const total = (s.queued ?? 0) + (s.sending ?? 0) + (s.sent ?? 0) + (s.failed ?? 0);
      const btn = (a, label, ic) => `<button class="btn sm" data-camp="${c.id}" data-act="${a}">${ic ? icon(ic) : ''}${label}</button>`;
      const actions = { draft: btn('preview', 'Preview & send', 'send') + btn('cancel', 'Delete'), sending: btn('pause', 'Pause', 'pause') + btn('cancel', 'Cancel'), paused: btn('resume', 'Resume', 'play') + btn('cancel', 'Cancel') }[c.status] ?? '';
      return `<tr><td><div class="nm" style="font-weight:600">${esc(c.name)}</div><div class="faint small">${c.channel === 'sms' ? 'Text' : 'Email'}${c.purpose === 'service' ? ' · service message' : ''} · ${fmtWhen(c.created_at)}</div></td>
        <td class="small">${c.contact_ids?.length ? `${c.contact_ids.length} hand-picked` : c.tags.length ? c.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('') + (c.tags.length > 1 ? ` (${c.tag_match})` : '') : 'Everyone'}</td>
        <td><span class="pill ${st[c.status] ?? 'plain'}">${esc(c.status)}</span></td>
        <td>${total ? `<div class="row" style="flex-wrap:nowrap"><div class="progress"><div style="width:${Math.round((s.sent ?? 0) / total * 100)}%"></div></div><span class="small nowrap">${s.sent ?? 0}/${total}${s.failed ? ` · <span class="bad">${s.failed} failed</span>` : ''}${s.skipped ? ` · ${s.skipped} skipped` : ''}</span></div>` : '<span class="faint">–</span>'}</td>
        <td class="nowrap" style="text-align:right">${actions}</td></tr>`;
    }).join('') || '<tr><td colspan="5" class="empty">No campaigns yet.</td></tr>'}</tbody></table></div></div>`;
  $('#newCampBtn').onclick = newCampaign;
  $('#page').onclick = async (e) => {
    const b = e.target.closest('[data-camp]'); if (!b) return;
    const id = b.dataset.camp, a = b.dataset.act;
    if (a === 'preview') return previewCampaign(id);
    if (a === 'cancel' && !(await confirmDialog('Cancel this campaign?', 'Messages still queued will not be sent.', { ok: 'Cancel campaign', danger: true }))) return;
    await api(`/api/campaigns/${id}/${a}`, { method: 'POST' }); toast(`Campaign ${a === 'cancel' ? 'cancelled' : a + 'd'}`); route();
  };
}

function newCampaign() {
  modal.open(`${modalHead('New campaign')}<form id="kForm"><div class="modal-b stack" style="gap:12px">
    <div class="form-grid"><label class="field"><span>Name</span><input class="input" name="name" required autofocus placeholder="e.g. Spring special"></label>
      <label class="field"><span>Send by</span><select class="input" name="channel" id="kChan"><option value="sms">Text</option><option value="email">Email</option></select></label>
      <label class="field"><span>To contacts tagged</span><input class="input" name="tags" list="taglist" placeholder="empty = everyone (with consent)"></label>
      <label class="field"><span>Match</span><select class="input" name="tag_match"><option value="any">Any of these tags</option><option value="all">All of these tags</option></select></label></div>
    <label class="field" id="kSubj" hidden><span>Subject</span><input class="input" name="subject"></label>
    <label class="field"><span>Message <span class="faint" id="kCount"></span></span><textarea class="input" name="body" required style="min-height:130px" placeholder="Hi {{first_name|there}}, …"></textarea></label>
    <p class="faint small" style="margin:0">Use {{first_name}}, {{last_name}} or {{name}}; {{first_name|there}} falls back to "there". Texts only go to people with text consent, ${APP.quiet}, with "Reply STOP to opt out." added.</p>
  </div><div class="modal-f"><button class="btn" type="button" data-close>Cancel</button><button class="btn primary">Create draft</button></div></form>`);
  const upd = () => { $('#kSubj').hidden = $('#kChan').value !== 'email'; const n = $('#kForm [name=body]').value.length; $('#kCount').textContent = $('#kChan').value === 'sms' && n ? `· ${n} characters, ~${Math.ceil((n + 24) / 153)} text segment${n + 24 > 160 ? 's' : ''}` : ''; };
  $('#kChan').onchange = upd; $('#kForm [name=body]').oninput = upd;
  $('#kForm').onsubmit = async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    const k = await api('/api/campaigns', { method: 'POST', body: { ...f, tags: splitTags(f.tags) } });
    toast('Draft created'); previewCampaign(k.id); if (pageName() === 'campaigns') route();
  };
}

async function previewCampaign(id) {
  const p = await api(`/api/campaigns/${id}/preview`);
  const reasons = Object.entries(p.skipped_reasons).map(([r, n]) => `${n} ${esc(r)}`).join(', ');
  modal.open(`${modalHead(`Preview: ${p.campaign.name}`)}<div class="modal-b stack" style="gap:12px">
    <div class="callout">${icon('info')}<div><b>${p.will_send}</b> will receive it.${p.skipped ? ` ${p.skipped} skipped: ${reasons}.` : ''}</div></div>
    ${p.samples.map((s) => `<div class="event"><div style="width:100%"><div class="faint small">${esc(s.to)}${s.subject ? ' · ' + esc(s.subject) : ''}</div><pre>${esc(s.body)}</pre></div></div>`).join('') || '<p class="muted">Nobody is eligible.</p>'}
  </div><div class="modal-f"><button class="btn" data-close>Close</button><button class="btn primary" id="kLaunch" ${p.will_send ? '' : 'disabled'}>${icon('send')}Send to ${p.will_send}</button></div>`, { wide: true });
  $('#kLaunch').onclick = async () => {
    if (!(await confirmDialog('Start sending?', `This sends to <b>${p.will_send}</b> ${p.will_send === 1 ? 'person' : 'people'} now (texts are spaced 25–60 seconds apart).`, { ok: 'Send now' }))) return previewCampaign(id);
    const r = await api(`/api/campaigns/${id}/launch`, { method: 'POST' });
    toast(`Queued ${r.queued} message${r.queued === 1 ? '' : 's'}`); if (pageName() === 'campaigns') route();
  };
}

// ---------------------------------------------------------------- sent
let sentFilter = '';
async function renderSent(token) {
  const [list, waiting] = await Promise.all([api(`/api/messages?limit=200${sentFilter ? '&status=' + sentFilter : ''}`), APP.manual ? api('/api/texts-to-send') : []]);
  if (token !== renderToken) return;
  setTop('Sent', 'Everything the CRM sent or queued');
  const chip = (k, label) => `<button class="chip ${sentFilter === k ? 'on' : ''}" data-sfilter="${k}">${label}</button>`;
  const st = { sent: 'paid', failed: 'invoiced', queued: 'booked', sending: 'quoted', skipped: 'expired', cancelled: 'expired' };
  const outbox = waiting.length ? `<div class="card" style="margin-bottom:16px"><div class="card-h"><h2>Texts to send</h2><span class="meta">${waiting.length}</span>
      <span class="right"><a class="small" href="https://voice.google.com/messages" target="_blank" rel="noopener">Open Google Voice ${icon('external')}</a></span></div><div class="card-b flush">
    <p class="muted small" style="margin:0;padding:10px 16px">Send each one from your phone or texting app, then mark it sent. Only text people between ${APP.quiet} their time.</p>
    ${waiting.map((m) => `<div class="list-item" data-text="${m.id}">${kindIcon('sms')}<div class="body"><div class="t"><span class="nm">${esc(m.contact_name || m.company || fmtPhone(m.to_addr))}</span><span class="faint small">${esc(fmtPhone(m.to_addr))}</span></div>
      <div style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(m.body)}</div>
      <div class="row" style="margin-top:8px"><button class="btn sm" data-t="number">Copy number</button><button class="btn sm" data-t="body">Copy message</button>
        <a class="btn ghost sm" href="sms:${esc(m.to_addr)}">Open texting app</a><span class="spacer"></span>
        <button class="btn ghost sm" data-t="skip">Don't send</button><button class="btn primary sm" data-t="sent">${icon('check')}Mark sent</button></div></div></div>`).join('')}</div></div>` : '';
  $('#page').innerHTML = `${outbox}<div class="chips" style="margin-bottom:14px">${chip('', 'All')}${chip('sent', 'Sent')}${chip('queued', 'Queued')}${chip('failed', 'Failed')}${chip('skipped', 'Skipped')}</div>
    <div class="card"><div class="card-b flush table-wrap"><table class="table"><thead><tr><th>To</th><th>Message</th><th>Status</th><th>When</th></tr></thead><tbody>
    ${list.map((m) => `<tr class="${m.contact_id ? 'click' : ''}" ${m.contact_id ? `data-cid="${m.contact_id}"` : ''}><td><div class="person">${kindIcon(m.channel)}<div><div class="nm">${esc(m.contact_name || '')}</div><div class="sb">${esc(m.to_addr)}</div></div></div></td>
      <td class="small"><div class="clip2" style="max-width:520px">${esc(m.subject ? m.subject + ' — ' : '')}${esc(m.body)}</div>${m.error ? `<div class="bad small clip1" style="max-width:520px">${esc(m.error)}</div>` : ''}</td>
      <td><span class="pill ${st[m.status] ?? 'plain'}">${esc(m.status)}</span></td><td class="muted nowrap">${fmtWhen(m.sent_at ?? m.created_at)}</td></tr>`).join('')
      || '<tr><td colspan="4" class="empty">Nothing here.</td></tr>'}</tbody></table></div></div>`;
  $('#page').onclick = async (e) => {
    const f = e.target.closest('[data-sfilter]'); if (f) { sentFilter = f.dataset.sfilter; return route(); }
    const t = e.target.closest('[data-t]'); if (!t) return;
    const m = waiting.find((x) => x.id === Number(t.closest('[data-text]').dataset.text));
    if (t.dataset.t === 'number' || t.dataset.t === 'body') {
      await navigator.clipboard.writeText(t.dataset.t === 'number' ? m.to_addr.replace(/^\+1/, '') : m.body);
      return toast('Copied');
    }
    await api('/api/texts-to-send/' + m.id, { method: 'POST', body: { sent: t.dataset.t === 'sent' } });
    toast(t.dataset.t === 'sent' ? 'Marked sent' : 'Removed'); await refreshStatus(); route();
  };
}

// ---------------------------------------------------------------- contact slide-over
let current = null; let ctab = 'activity';
function closeContact() { $('#slide').classList.remove('on'); $('#scrim').classList.remove('on'); current = null; }
$('#scrim').onclick = closeContact;

async function openContact(id, tab) {
  if (!id) return;
  const data = await api('/api/contacts/' + id);
  current = data.contact; if (tab) ctab = tab;
  renderContact(data);
  $('#slide').classList.add('on'); $('#scrim').classList.add('on');
}

function renderContact({ contact: c, history, docs, consent, notes = [], jobs = [], supplier = null }) {
  const name = supplier?.company || displayName(c);
  const open = docs.filter((d) => d.kind === 'invoice' && d.amount_due > 0 && d.status !== 'DRAFT' && d.status !== 'PAID').reduce((s, d) => s + d.amount_due, 0);
  $('#slide').innerHTML = `
    <div class="slide-h">
      <div class="who">${avatar(name, 'lg')}<div style="min-width:0;flex:1"><div class="row" style="gap:10px"><h2 class="clip1">${esc(name)}</h2>${stagePill(c.stage)}</div>
        <div class="facts">${c.phone ? `<span>${icon('phone')}${esc(fmtPhone(c.phone))}</span>` : ''}${c.email ? `<span>${icon('email')}${esc(c.email)}</span>` : ''}${c.address ? `<span>${icon('pin')}${esc(c.address)}</span>` : ''}${c.company && c.company !== name ? `<span>${icon('building')}${esc(c.company)}</span>` : ''}${open ? `<span class="bad">${icon('dollar')}${usd(open)} owed</span>` : ''}</div></div>
        <button class="btn ghost icon" id="slideClose" aria-label="Close">${icon('x')}</button></div>
      <div class="quick">
        ${c.phone ? `<button class="btn sm" data-compose="sms" ${!APP.sms ? 'disabled title="Texting is not set up (Settings)"' : c.sms_opt_out ? 'disabled title="Opted out of texts"' : ''}>${icon('sms')}Text</button>` : ''}
        ${c.email ? `<button class="btn sm" data-compose="email" ${!APP.email ? 'disabled title="Email is not set up (Settings)"' : c.email_opt_out ? 'disabled title="Opted out of email"' : ''}>${icon('email')}Email</button>` : ''}
        <button class="btn sm" data-ctab-go="notes">${icon('note')}Note</button>
        ${supplier ? `<button class="btn sm" data-sup-ask="${c.id}">${icon('send')}Ask for price</button>
        <button class="btn sm" data-sup-edit="${c.id}">${icon('truck')}Supplier info</button>` : `<button class="btn sm" data-job-new="${c.id}">${icon('calendar')}Job</button>
        <button class="btn sm" data-new-est="${c.id}">${icon('file')}New estimate</button>`}
        <span class="spacer"></span>${c.tags.filter((t) => !['twilio', 'manual', 'wave', 'supplier'].includes(t)).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}
      </div>
      ${supplier ? `<div class="sup-strip small"><span class="pill plain">Supplier</span>${supplier.carries.map((m) => `<span class="tag">${esc(m)}</span>`).join('')}${supplier.delivers ? '<span class="muted">· delivers</span>' : ''}${supplier.hours ? `<span class="muted">· ${esc(supplier.hours)}</span>` : ''}${supplier.account_no ? `<span class="muted">· Acct ${esc(supplier.account_no)}</span>` : ''}</div>` : ''}
      ${pinnedHtml(notes)}
      <div class="tabs">${[['activity', 'Activity', history.length], ['notes', 'Notes', notes.length], ...(supplier && !jobs.length ? [] : [['jobs', 'Jobs', jobs.filter((j) => j.status === 'open').length]]), ...(supplier && !docs.length ? [] : [['estimates', 'Estimates & invoices', docs.length]]), ['details', 'Details']].map(([k, l, n]) =>
        `<button class="${ctab === k ? 'on' : ''}" data-ctab="${k}">${l}${n ? `<span class="n">${n}</span>` : ''}</button>`).join('')}</div>
    </div>
    <div class="slide-b ${ctab === 'activity' ? 'chat' : ''}" id="slideBody">${ctab === 'activity' ? activityHtml(c, history) : ctab === 'notes' ? notesHtml(c, notes, jobs) : ctab === 'jobs' ? jobsTabHtml(c, jobs, docs) : ctab === 'estimates' ? docsHtml(c, docs) : detailsHtml(c, consent)}</div>`;
  if (supplier && ((ctab === 'jobs' && !jobs.length) || (ctab === 'estimates' && !docs.length))) { ctab = 'activity'; return renderContact({ contact: c, history, docs, consent, notes, jobs, supplier }); }
  $('#slideClose').onclick = closeContact;
  $$('#slide [data-ctab]').forEach((b) => b.onclick = () => { ctab = b.dataset.ctab; openContact(c.id); });
  if (ctab === 'activity') { const cv = $('#convo'); cv.scrollTop = cv.scrollHeight; wireComposer(c); }
  if (ctab === 'details') wireDetails(c);
  if (ctab === 'notes') { wireNotes(c); $('#nBody').focus(); }
  $$('#slide [data-ctab-go]').forEach((b) => b.onclick = () => { ctab = b.dataset.ctabGo; openContact(c.id); });
}

function activityHtml(c, history) {
  let lastDay = '';
  const items = [...history].reverse().map((h) => {
    const d = toDate(h.at); const k = dayKey(d);
    const sep = k !== lastDay ? `<div class="day">${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', timeZone: TZ })}</div>` : '';
    lastDay = k;
    if (h.kind === 'sms' || h.kind === 'mms') {
      const by = h.src === 'crm' ? ` · via CRM${h.detail ? ' · ' + esc(h.detail) : ''}${h.source !== 'sent' ? ' · ' + esc(h.source) : ''}` : '';
      return `${sep}<div class="bubble ${h.direction}">${esc(msgText(h.body, h.kind) || 'Picture message')}<span class="meta">${fmtTime(d)}${by}</span></div>`;
    }
    if (h.kind === 'email') {
      const label = h.src === 'crm' ? `Email sent${h.detail ? ' · ' + esc(h.detail) : ''}${h.source !== 'sent' ? ' · ' + esc(h.source) : ''}` : 'Email reply';
      return `${sep}<div class="event">${kindIcon('email')}<div style="min-width:0;flex:1"><div class="t">${label} <span class="faint small">${fmtTime(d)}</span></div><pre>${esc(h.src === 'crm' ? h.body : h.body + (h.detail ? '\n\n' + h.detail : ''))}</pre></div></div>`;
    }
    return sep;
  }).join('');
  const canSms = APP.sms && c.phone && !c.sms_opt_out, canEmail = APP.email && c.email && !c.email_opt_out;
  return `<div class="convo" id="convo">${items || `<div class="empty">${icon('sms')}<div>No conversation yet.</div></div>`}</div>
    ${canSms || canEmail ? `<div class="composer">
      <div class="row"><div class="seg" id="chanSeg">${canSms ? '<button class="on" data-ch="sms">Text</button>' : ''}${canEmail ? `<button class="${canSms ? '' : 'on'}" data-ch="email">Email</button>` : ''}</div>
        <span class="faint small" id="chanNote"></span></div>
      <input class="input" id="cSubj" placeholder="Subject" ${canSms ? 'hidden' : ''}>
      <div class="row" style="align-items:flex-end;flex-wrap:nowrap"><textarea class="input" id="cBody" placeholder="Write a message…"></textarea><button class="btn primary" id="cSend">${icon('send')}Send</button></div>
      ${APP.manual && c.phone ? '<div class="row"><button class="btn ghost sm" id="logReply">Log a text they sent</button></div>' : ''}
      ${canSms && !c.sms_consent && !c.tags.includes('supplier') ? `<div class="row" id="askRow">${askButton('cBody')}</div>` : ''}
    </div>` : '<div class="composer"><span class="faint small">No way to message this contact: no phone or email, they opted out, or texting and email aren\'t set up in Settings.</span></div>'}`;
}

function logReply(c) {
  modal.open(`${modalHead('Log a text they sent', displayName(c))}<div class="modal-b"><label class="field"><span>What they said, word for word</span><textarea class="input" id="lrBody" style="min-height:100px" autofocus></textarea></label>
      <p class="faint small" style="margin:8px 0 0">STOP opts them out. YES to your offers question saves their permission.</p></div>
    <div class="modal-f"><button class="btn" data-close>Cancel</button><button class="btn primary" id="lrGo">Save</button></div>`);
  $('#lrGo').onclick = async () => {
    const out = await api(`/api/contacts/${c.id}/reply`, { method: 'POST', body: { body: $('#lrBody').value } });
    modal.close(); toast(out.optOut ? 'Saved. They are opted out of texts' : out.consent ? 'Saved. They agreed to get offers' : 'Saved'); openContact(c.id, 'activity');
  };
}

function wireComposer(c) {
  if ($('#logReply')) $('#logReply').onclick = () => logReply(c);
  const seg = $('#chanSeg'); if (!seg) return;
  let ch = seg.querySelector('.on')?.dataset.ch;
  const note = () => { $('#chanNote').textContent = ch === 'sms' ? (c.tags.includes('supplier') ? `From ${APP.smsFrom} · supplier: no "Reply STOP" line` : c.sms_consent ? `From ${APP.smsFrom}` : `From ${APP.smsFrom} · no marketing consent on file`) : `From ${APP.emailFrom}`; $('#cSubj').hidden = ch !== 'email'; if ($('#askRow')) $('#askRow').hidden = ch !== 'sms'; };
  note();
  seg.onclick = (e) => { const b = e.target.closest('[data-ch]'); if (!b) return; ch = b.dataset.ch; $$('#chanSeg button').forEach((x) => x.classList.toggle('on', x === b)); note(); };
  $('#cSend').onclick = async () => {
    const body = $('#cBody').value.trim(); if (!body) return;
    if (!(await confirmDialog(`Send this ${ch === 'sms' ? 'text' : 'email'}?`, `To <b>${esc(displayName(c))}</b> at ${esc(ch === 'sms' ? fmtPhone(c.phone) : c.email)}.`, { ok: 'Send' }))) return;
    await api('/api/messages', { method: 'POST', body: { channel: ch, contact_id: c.id, subject: $('#cSubj')?.value, body } });
    if (goSendByHand(ch)) return;
    toast(`${ch === 'sms' ? 'Text' : 'Email'} queued. It goes out within a minute or two`); openContact(c.id, 'activity');
  };
}

const ACCEPTABLE = ['DRAFT', 'SAVED', 'APPROVED', 'SENT', 'VIEWED', 'EXPIRED'];
function docsHtml(c, docs) {
  const view = (d) => d.view_url ? `<a class="btn ghost sm" href="${esc(d.view_url)}" target="_blank" rel="noopener">${icon('external')}Wave</a>` : '';
  return `<div class="row" style="margin-bottom:12px"><button class="btn primary sm" data-new-est="${c.id}">${icon('plus')}New estimate</button><span class="spacer"></span>
      ${docs.length ? `<span class="faint small">Tick to send:</span>
      <button class="btn sm" data-doc-send="sms" ${!APP.sms ? 'disabled title="Texting is not set up (Settings)"' : c.phone ? '' : 'disabled title="No phone number"'}>${icon('sms')}Text</button>
      <button class="btn sm" data-doc-send="email" ${!APP.email ? 'disabled title="Email is not set up (Settings)"' : c.email ? '' : 'disabled title="No email address"'}>${icon('email')}Email</button>` : ''}</div>
    ${docs.length ? `<div class="card"><div class="card-b flush table-wrap"><table class="table"><tbody>${docs.map((d) => `<tr>
      <td style="width:28px"><input type="checkbox" class="docpick" value="${esc(d.id)}" aria-label="Select ${d.kind} #${esc(d.number)}" style="accent-color:var(--brand)"></td>
      <td><b>${d.kind === 'invoice' ? 'Invoice' : 'Estimate'} #${esc(d.number)}</b><div class="faint small">${fmtDate(d.doc_date)}${d.subhead ? ' · ' + esc(d.subhead) : ''}</div></td>
      <td class="num">${usd(d.total)}${d.kind === 'invoice' && d.amount_due > 0 && !['DRAFT', 'PAID'].includes(d.status) ? `<div class="bad small">${usd(d.amount_due)} due</div>` : ''}</td>
      <td><span class="pill plain">${esc(d.status.toLowerCase())}</span>${d.last_viewed_at ? `<div class="faint small">opened ${fmtWhen(d.last_viewed_at)}</div>` : ''}</td>
      <td class="nowrap" style="text-align:right">${d.kind === 'estimate' && ['SENT', 'VIEWED'].includes(d.status) ? `<button class="btn sm" data-fu="${esc(d.id)}">Follow up</button> ` : ''}${d.kind === 'invoice' && d.amount_due > 0 && ['SENT', 'VIEWED', 'PARTIAL', 'OVERDUE', 'UNPAID'].includes(d.status) ? `<button class="btn sm" data-fu="${esc(d.id)}">Send reminder</button> ` : ''}${d.kind === 'estimate' && ACCEPTABLE.includes(d.status) ? `<button class="btn sm" data-doc-accept="${esc(d.id)}" data-num="${esc(d.number)}">Mark accepted</button> ` : ''}${view(d)}</td></tr>
      ${d.items ? `<tr><td></td><td colspan="4" class="muted small" style="padding-top:0">${esc(d.items.slice(0, 160))}</td></tr>` : ''}`).join('')}</tbody></table></div></div>`
      : `<div class="empty">${icon('file')}<div>No estimates or invoices yet.</div></div>`}`;
}

const CONSENT_ACTION = { granted: 'Agreed', withdrawn: 'Permission removed', opted_out: 'Opted out', opted_in: 'Opt-out undone' };
function consentProof(c, log = []) {
  const line = (ch, label) => c[`${ch}_consent`]
    ? `<div class="small"><span class="ok">${icon('check')}</span> ${label}: agreed${c[`${ch}_consent_at`] ? ` ${fmtDate(c[`${ch}_consent_at`])}` : ''} · <span class="muted">${esc(c[`${ch}_consent_source`] || 'no proof recorded')}</span></div>`
    : '';
  const lines = line('sms', 'Marketing texts') + line('email', 'Marketing emails');
  return `${lines}${log.length ? `<details style="margin-top:6px"><summary class="small muted">Permission record (${log.length})</summary><div class="stack" style="gap:8px;margin-top:8px">${log.map((x) => `<div class="small"><b>${CONSENT_ACTION[x.action] ?? esc(x.action)}</b> · ${x.channel === 'sms' ? 'texts' : 'email'} · ${fmtWhen(x.at)}<div class="muted">${esc(x.source)}</div>${x.evidence ? `<pre class="faint" style="margin:4px 0 0;white-space:pre-wrap">${esc(x.evidence)}</pre>` : ''}</div>`).join('')}</div></details>` : ''}`;
}

function detailsHtml(c, consent = []) {
  const opt = (ch) => c[`${ch}_opt_out`] ? `<span class="bad small">opted out</span> <button class="btn ghost sm" type="button" data-optin="${ch}">Undo</button>` : '';
  return `<form id="dForm" class="stack" style="gap:12px">
    <div class="form-grid"><label class="field"><span>First name</span><input class="input" name="first_name" value="${esc(c.first_name)}"></label><label class="field"><span>Last name</span><input class="input" name="last_name" value="${esc(c.last_name)}"></label>
      <label class="field"><span>Phone</span><input class="input" name="phone" value="${esc(c.phone ?? '')}"></label><label class="field"><span>Email</span><input class="input" name="email" value="${esc(c.email ?? '')}"></label>
      <label class="field"><span>Company</span><input class="input" name="company" value="${esc(c.company)}"></label><label class="field"><span>Address</span><input class="input" name="address" value="${esc(c.address)}"></label></div>
    <label class="field"><span>Tags</span><input class="input" name="tags" list="taglist" value="${esc(c.tags.join(', '))}"></label>
    <label class="field"><span>Notes</span><textarea class="input" name="notes" style="min-height:120px">${esc(c.notes)}</textarea></label>
    <div class="card" style="padding:12px 14px"><div class="row"><label class="check"><input type="checkbox" name="sms_consent" ${c.sms_consent ? 'checked' : ''}>Agreed to receive marketing texts</label>${opt('sms')}</div>
      <div class="row" style="margin-top:6px"><label class="check"><input type="checkbox" name="email_consent" ${c.email_consent ? 'checked' : ''}>Agreed to receive marketing emails</label>${opt('email')}</div>
      ${consentSourceField('dc')}
      <div style="margin-top:8px">${consentProof(c, consent)}</div></div>
    <div class="row"><button class="btn primary">Save changes</button><span class="spacer"></span>
      ${c.phone && !c.sms_opt_out ? '<button class="btn" type="button" id="dOptOut">Opt out of texts</button>' : ''}
      <button class="btn danger" type="button" id="dDelete">${icon('trash')}Delete</button></div>
    <p class="faint small" style="margin:0">Added ${fmtDate(c.created_at)} · updated ${fmtWhen(c.updated_at)}</p></form>`;
}

function wireDetails(c) {
  wireConsentSource('dc');
  const newlyGranted = () => ['sms', 'email'].some((ch) => $(`#dForm [name=${ch}_consent]`).checked && !c[`${ch}_consent`]);
  $$('#dForm [name$=_consent]').forEach((x) => x.onchange = () => { $('#dcWrap').hidden = !newlyGranted(); });
  $('#dForm').onsubmit = async (e) => {
    e.preventDefault(); const f = new FormData(e.target);
    const body = { id: c.id, tags: splitTags(f.get('tags')), sms_consent: !!f.get('sms_consent'), email_consent: !!f.get('email_consent') };
    if (newlyGranted()) body.consent_source = consentSourceValue('dc');
    for (const k of ['first_name', 'last_name', 'company', 'address', 'notes']) body[k] = f.get(k);
    for (const k of ['phone', 'email']) body[k] = f.get(k) || null;
    await api('/api/contacts', { method: 'POST', body }); toast('Saved'); loadTags(); openContact(c.id);
  };
  $$('#dForm [data-optin]').forEach((b) => b.onclick = async () => {
    const ch = b.dataset.optin;
    if (!(await confirmDialog('Undo opt-out?', `Only do this if ${esc(displayName(c))} asked to receive ${ch === 'sms' ? 'texts' : 'emails'} again.`, { ok: 'Undo opt-out' }))) return openContact(c.id);
    await api('/api/opt-out', { method: 'POST', body: { address: ch === 'sms' ? c.phone : c.email, channel: ch, opted_out: false } }); openContact(c.id);
  });
  $('#dOptOut') && ($('#dOptOut').onclick = async () => {
    if (!(await confirmDialog('Opt out of texts?', `${esc(displayName(c))} won't receive any texts from the CRM, and anything queued is cancelled.`, { ok: 'Opt out', danger: true }))) return openContact(c.id);
    await api('/api/opt-out', { method: 'POST', body: { address: c.phone, channel: 'sms' } }); toast('Opted out of texts'); openContact(c.id);
  });
  $('#dDelete').onclick = async () => {
    if (!(await confirmDialog(`Delete ${esc(displayName(c))}?`, 'This removes the contact and their history from the CRM. Nothing changes in Wave.', { ok: 'Delete contact', danger: true }))) return openContact(c.id);
    await api('/api/contacts/' + c.id, { method: 'DELETE' }); toast('Contact deleted'); closeContact(); loadTags(); route();
  };
}

// ---------------------------------------------------------------- estimates: build, send, accept
let PRODUCTS = null;
async function products() {
  if (!PRODUCTS) {
    PRODUCTS = await api('/api/wave/products');
    $('#productlist').innerHTML = PRODUCTS.map((p) => `<option value="${esc(p.name)}">`).join('');
  }
  return PRODUCTS;
}

function pickContact(title) {
  return new Promise((resolve) => {
    modal.open(`${modalHead(title)}<div class="modal-b"><input class="input" id="pq" placeholder="Search name, phone, email, address…" autofocus>
      <div id="pres" style="margin-top:8px;max-height:50vh;overflow-y:auto"></div>
      <p class="faint small">Not in the CRM yet? Close this, add them under Contacts → New contact, then try again.</p></div>`);
    const run = async () => {
      const { contacts } = await api('/api/contacts?' + new URLSearchParams({ q: $('#pq').value, exclude_tag: 'call-only', limit: 20 }));
      $('#pres').innerHTML = contacts.map((c) => `<div class="list-item" data-pick="${c.id}">${avatar(displayName(c))}<div class="body"><div class="nm">${esc(displayName(c))}</div><div class="faint small clip1">${esc([fmtPhone(c.phone), c.email, c.address].filter(Boolean).join(' · '))}</div></div></div>`).join('') || '<div class="empty small">No matches.</div>';
    };
    let t; $('#pq').oninput = () => { clearTimeout(t); t = setTimeout(run, 200); }; run();
    $('#pres').onclick = (e) => { const el = e.target.closest('[data-pick]'); if (el) resolve(Number(el.dataset.pick)); };
  });
}

async function newEstimate(contactId) {
  if (!contactId) contactId = await pickContact('New estimate: who is it for?');
  const [{ contact: c }] = await Promise.all([api('/api/contacts/' + contactId), products()]);
  const options = [{ subhead: '', items: [{ product: '', description: '', quantity: 1, price: '' }] }];
  const total = (o) => o.items.reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.price) || 0), 0);
  const render = () => {
    $('#estBody').innerHTML = options.map((o, oi) => `<div class="opt" data-oi="${oi}">
      <div class="row" style="margin-bottom:10px"><b>${options.length > 1 ? 'Option ' + (oi + 1) : 'Estimate'}</b>
        <input class="input" data-f="subhead" value="${esc(o.subhead)}" placeholder="${options.length > 1 ? 'e.g. Repair' : 'Heading (optional)'}" style="flex:1;min-width:180px">
        ${options.length > 1 ? `<button class="btn ghost sm" type="button" data-rm-opt>${icon('trash')}Remove</button>` : ''}</div>
      <div class="line line-h hide-sm"><span>Product</span><span>Description</span><span>Qty</span><span>Price</span><span></span></div>
      ${o.items.map((i, ii) => `<div class="line" data-ii="${ii}">
        <input class="input" data-f="product" list="productlist" value="${esc(i.product)}" placeholder="Pick from your Wave products">
        <textarea class="input" data-f="description" placeholder="What's included">${esc(i.description)}</textarea>
        <input class="input" data-f="quantity" type="number" min="0" step="any" value="${esc(i.quantity)}">
        <input class="input" data-f="price" type="number" min="0" step="0.01" value="${esc(i.price)}" placeholder="0.00">
        <button class="btn ghost icon" type="button" data-rm-line aria-label="Remove line" ${o.items.length > 1 ? '' : 'disabled'}>${icon('x')}</button></div>`).join('')}
      <div class="row"><button class="btn ghost sm" type="button" data-add-line>${icon('plus')}Add line</button><span class="spacer"></span><span>Total <b class="money" data-total>${usd(total(o))}</b></span></div>
    </div>`).join('');
  };
  modal.open(`${modalHead('New estimate', displayName(c))}<div class="modal-b">
      <div class="callout" style="margin-bottom:12px">${icon('info')}<div>Saved in Wave as a <b>draft</b> with the terms from Settings. Nothing is sent until you choose to. For choices (e.g. repair vs. replace), add another option. Each becomes its own estimate.</div></div>
      <div id="estBody"></div><button class="btn sm" type="button" data-add-opt>${icon('plus')}Add another option</button></div>
    <div class="modal-f"><span class="faint small" style="margin-right:auto">${esc([fmtPhone(c.phone), c.email, c.address].filter(Boolean).join(' · '))}</span><button class="btn" data-close>Cancel</button><button class="btn primary" id="estCreate">Create draft in Wave</button></div>`, { wide: true });
  render();
  const box = $('#modal');
  box.oninput = (e) => {
    const f = e.target.dataset.f; if (!f) return;
    const o = options[e.target.closest('[data-oi]').dataset.oi];
    const lineEl = e.target.closest('[data-ii]');
    if (!lineEl) { o[f] = e.target.value; return; }
    const item = o.items[lineEl.dataset.ii]; item[f] = e.target.value;
    if (f === 'product') {
      const p = PRODUCTS.find((x) => x.name === e.target.value);
      if (p) {
        if (!item.description && p.description) { item.description = p.description; lineEl.querySelector('[data-f=description]').value = p.description; }
        if (!item.price && p.price) { item.price = p.price; lineEl.querySelector('[data-f=price]').value = p.price; }
      }
    }
    e.target.closest('.opt').querySelector('[data-total]').textContent = usd(total(o));
  };
  box.onclick = async (e) => {
    const optEl = e.target.closest('[data-oi]'); const o = optEl && options[optEl.dataset.oi];
    if (e.target.closest('[data-add-line]')) { o.items.push({ product: '', description: '', quantity: 1, price: '' }); render(); }
    else if (e.target.closest('[data-rm-line]')) { o.items.splice(e.target.closest('[data-ii]').dataset.ii, 1); render(); }
    else if (e.target.closest('[data-add-opt]')) { options.push({ subhead: '', items: options.at(-1).items.map((i) => ({ ...i, price: '' })) }); render(); $('#estCreate').textContent = 'Create drafts in Wave'; }
    else if (e.target.closest('[data-rm-opt]')) { options.splice(optEl.dataset.oi, 1); render(); }
    else if (e.target.closest('#estCreate')) {
      const bad = options.flatMap((op) => op.items).find((i) => !PRODUCTS.some((p) => p.name === i.product) || i.price === '' || !(Number(i.price) >= 0));
      if (bad) return toast(`Each line needs a product from your Wave list and a price ("${bad.product || 'blank product'}")`, 'error');
      const btn = $('#estCreate'); btn.disabled = true; btn.textContent = 'Creating…';
      try {
        const r = await api('/api/wave/estimates', { method: 'POST', body: { contact_id: c.id, options } });
        box.oninput = null; box.onclick = null;
        modal.open(`${modalHead('Draft created in Wave')}<div class="modal-b stack" style="gap:10px">
          ${r.estimates.map((x) => `<div class="row"><span class="kind-ic">${icon('file')}</span><b>Estimate #${esc(x.estimateNumber)}</b><span class="spacer"></span><b class="money">${esc(x.total.value)}</b></div>`).join('')}
          <p class="muted small" style="margin:0">Saved as ${r.estimates.length > 1 ? 'drafts' : 'a draft'} in Wave${r.customer.created ? ' (new Wave customer created)' : ''}. Send now, or later from the contact's Estimates tab.</p></div>
          <div class="modal-f"><button class="btn" data-close>Not now</button>${APP.email && c.email ? `<button class="btn" id="aEmail">${icon('email')}Email to customer</button>` : ''}${APP.sms && c.phone ? `<button class="btn primary" id="aSms">${icon('sms')}Text to customer</button>` : ''}</div>`);
        const ids = r.estimates.map((x) => x.id);
        $('#aSms') && ($('#aSms').onclick = () => sendFlow(c.id, ids, 'sms'));
        $('#aEmail') && ($('#aEmail').onclick = () => sendFlow(c.id, ids, 'email'));
        if (current?.id === c.id) openContact(c.id, 'estimates');
        if (['money', 'pipeline', 'home'].includes(pageName())) route();
      } catch { btn.disabled = false; btn.textContent = 'Create draft in Wave'; }
    }
  };
}

async function sendFlow(contactId, docIds, channel) {
  const { contact: c } = await api('/api/contacts/' + contactId);
  const m = await api('/api/wave/compose', { method: 'POST', body: { contact_id: contactId, doc_ids: docIds, channel } });
  const to = channel === 'sms' ? fmtPhone(c.phone) : c.email;
  modal.open(`${modalHead(channel === 'sms' ? 'Text to customer' : 'Email to customer', `${displayName(c)} · ${to}`)}<div class="modal-b stack" style="gap:12px">
      <p class="muted small" style="margin:0">Sent ${channel === 'sms' ? `from ${APP.smsFrom}` : `from ${APP.emailFrom}`}. The <code>[estimate #… link]</code> placeholders become the real links. Drafts are finalized in Wave; Wave itself emails no one.</p>
      ${channel === 'email' ? `<label class="field"><span>Subject</span><input class="input" id="sSubj" value="${esc(m.subject)}"></label>` : ''}
      <label class="field"><span>Message</span><textarea class="input" id="sBody" style="min-height:230px" autofocus>${esc(m.body)}</textarea></label>
      ${m.asked ? `<p class="faint small" style="margin:0">The P.S. about deals is added once per person, so it won't be in their later texts. A YES reply signs them up, with proof. Delete it if you'd rather not ask.</p>` : ''}
      ${channel === 'sms' && !c.sms_consent && !m.asked ? `<div class="row">${askButton('sBody')}<span class="faint small">They aren't signed up for offers yet. A YES reply signs them up, with proof.</span></div>` : ''}
      <p class="faint small" style="margin:0">${channel === 'sms' ? `${howTexts()} "Reply STOP to opt out." is added.` : 'Your address and an unsubscribe line are added at the bottom.'}</p></div>
    <div class="modal-f"><button class="btn" data-close>Cancel</button><button class="btn primary" id="sGo">${icon('send')}Send ${channel === 'sms' ? 'text' : 'email'}</button></div>`, { wide: true });
  $('#sGo').onclick = async () => {
    const btn = $('#sGo'); btn.disabled = true; btn.textContent = 'Sending…';
    try {
      const r = await api('/api/wave/send', { method: 'POST', body: { contact_id: contactId, doc_ids: docIds, channel, subject: $('#sSubj')?.value, body: $('#sBody').value } });
      modal.close(); if (goSendByHand(channel)) return;
      toast(`${channel === 'sms' ? 'Text' : 'Email'} queued to ${r.to} with ${r.docs.join(', ')}`);
      if (current?.id === contactId) openContact(contactId);
      if (['money', 'pipeline', 'home'].includes(pageName())) route();
    } catch { btn.disabled = false; btn.textContent = 'Send'; }
  };
}

document.addEventListener('click', async (e) => {
  const ne = e.target.closest('[data-new-est]');
  if (ne) { e.preventDefault(); return newEstimate(ne.dataset.newEst ? Number(ne.dataset.newEst) : null); }
  const orv = e.target.closest('[data-optrev]');
  if (orv) {
    e.preventDefault();
    await api('/api/consent/review', { method: 'POST', body: { id: orv.dataset.optrev, action: orv.dataset.a } });
    toast(orv.dataset.a === 'keep' ? 'Opted out of texts' : 'Done. They can get texts again'); return route();
  }
  const sa = e.target.closest('[data-sup-ask]');
  if (sa) { e.preventDefault(); return askSuppliers({ ids: sa.dataset.supAsk ? [Number(sa.dataset.supAsk)] : [], channel: sa.dataset.ch || 'auto' }); }
  const se = e.target.closest('[data-sup-edit]');
  if (se) { e.preventDefault(); return editSupplier(se.dataset.supEdit ? Number(se.dataset.supEdit) : null); }
  const jn = e.target.closest('[data-job-new]');
  if (jn) { e.preventDefault(); return newJob(jn.dataset.jobNew ? Number(jn.dataset.jobNew) : null); }
  const je = e.target.closest('[data-job-est]');
  if (je) { e.preventDefault(); return openJob(await api('/api/jobs/from-estimate/' + encodeURIComponent(je.dataset.jobEst))); }
  const jo = e.target.closest('[data-job]');
  if (jo && !e.target.closest('.modal')) { e.preventDefault(); return openJob(Number(jo.dataset.job)); }
  const fu = e.target.closest('[data-fu]');
  if (fu) { e.preventDefault(); return followUp(fu.dataset.fu); }
  if (e.target.closest('[data-fu-settings]')) { e.preventDefault(); return followUpSettings(); }
  const comp = e.target.closest('[data-compose]');
  if (comp && current) {
    ctab = 'activity'; await openContact(current.id);
    const b = $(`#chanSeg [data-ch="${comp.dataset.compose}"]`); b?.click(); $('#cBody')?.focus(); return;
  }
  const send = e.target.closest('[data-doc-send]');
  if (send && current) {
    const ids = $$('#slide .docpick:checked').map((x) => x.value);
    if (!ids.length) return toast('Tick the estimate(s) or invoice(s) to send first', 'error');
    return sendFlow(current.id, ids, send.dataset.docSend);
  }
  const acc = e.target.closest('[data-doc-accept]');
  if (acc && current) {
    if (!(await confirmDialog(`Mark estimate #${esc(acc.dataset.num)} accepted?`, 'Use this when the customer agreed by phone or text. It is recorded in Wave; nothing is sent.', { ok: 'Mark accepted' }))) return;
    await api(`/api/wave/estimates/${encodeURIComponent(acc.dataset.docAccept)}/accept`, { method: 'POST' });
    toast(`Estimate #${acc.dataset.num} marked accepted`); openContact(current.id, 'estimates'); return;
  }
  const href = e.target.closest('[data-href]');
  if (href) { location.hash = href.dataset.href; return; }
  const cid = e.target.closest('[data-cid]');
  if (cid && cid.dataset.cid && !e.target.closest('.slide') && !e.target.closest('.modal') && !e.target.closest('button')) {
    e.preventDefault(); openContact(Number(cid.dataset.cid));
  }
});

// ---------------------------------------------------------------- notes
const AUTHOR_KEY = 'crm.author';
const author = () => { try { return localStorage.getItem(AUTHOR_KEY) || ''; } catch { return ''; } };
const setAuthor = (v) => { try { localStorage.setItem(AUTHOR_KEY, v); } catch { /* private window: notes go unsigned */ } };

/** Asks once (per browser) who is writing, so the two owners can tell their notes apart. */
function askAuthor() {
  return new Promise((resolve) => {
    modal.open(`${modalHead('Who is writing?')}<div class="modal-b stack" style="gap:12px">
        <p class="muted small" style="margin:0">Notes are signed so you can tell who wrote what. Saved on this browser.</p>
        <label class="field"><span>Your name</span><input class="input" id="auName" value="${esc(author())}" placeholder="e.g. Sam" autofocus></label></div>
      <div class="modal-f"><button class="btn" data-close>Skip</button><button class="btn primary" id="auGo">Save</button></div>`);
    let done = false;
    modal.onclose = () => { if (!done) resolve(author()); };
    const go = () => { const v = $('#auName').value.trim(); if (v) setAuthor(v); done = true; modal.close(); resolve(v || author()); };
    $('#auGo').onclick = go; $('#auName').onkeydown = (e) => { if (e.key === 'Enter') go(); };
  });
}

const NOTE_TEMPLATES = [
  ['Phone call', 'What they want:\nWhen they want it:\nAddress:\nBudget:\nHow they found us:\n'],
  ['Site visit', 'Measurements:\n\nWhat we saw:\n\nAccess / where to park:\n'],
  ['Gate code / access', 'Access: '],
];

const noteHtml = (n) => `<div class="note ${n.pinned ? 'is-pinned' : ''}" data-note="${n.id}">
  <div class="meta">${n.pinned ? icon('pushpin') : ''}<b>${esc(n.author || 'Someone')}</b><span>${fmtFull(n.created_at)}${n.updated_at ? ' · edited' : ''}</span>
    ${n.job_id && n.job_title ? `<a href="#" class="has on" data-job="${n.job_id}">${icon('calendar')}${esc(n.job_title)}</a>` : ''}
    <span class="acts"><button class="btn ghost sm icon" data-npin title="${n.pinned ? 'Unpin' : 'Pin to the top of their page'}" aria-label="Pin">${icon('pushpin')}</button>
      <button class="btn ghost sm icon" data-nedit title="Edit" aria-label="Edit">${icon('edit')}</button>
      <button class="btn ghost sm icon" data-ndel title="Delete" aria-label="Delete">${icon('trash')}</button></span></div>
  <div class="txt">${esc(n.body)}</div></div>`;

function notesHtml(c, notes, jobs) {
  const openJobs = jobs.filter((j) => j.status === 'open');
  return `<div class="stack" style="gap:12px">
    <div class="card" style="padding:12px">
      <textarea class="input" id="nBody" placeholder="What do they want? When? Measurements, gate codes, anything worth remembering…" style="min-height:120px"></textarea>
      <div class="row" style="margin-top:8px;gap:8px">
        <div class="chips">${NOTE_TEMPLATES.map(([l], i) => `<button class="chip" type="button" data-tpl="${i}">${esc(l)}</button>`).join('')}</div><span class="spacer"></span>
        ${openJobs.length ? `<select class="input" id="nJob" style="width:auto;max-width:220px" title="Attach to a job"><option value="">Not for a job</option>${openJobs.map((j) => `<option value="${j.id}">${esc(j.title)}${j.date ? ' · ' + fmtDate(j.date) : ''}</option>`).join('')}</select>` : ''}
        <button class="btn primary sm" id="nSave">Save note</button></div>
      <div class="faint small" style="margin-top:6px">${author() ? `Signed as ${esc(author())} · <a href="#" id="nWho">change</a>` : '<a href="#" id="nWho">Sign your notes</a>'} · Ctrl+Enter saves</div>
    </div>
    ${notes.length ? notes.map(noteHtml).join('') : `<div class="empty">${icon('note')}<div>No notes yet. Jot down what they want on your next call.</div></div>`}
  </div>`;
}

function wireNotes(c) {
  const save = async () => {
    const body = $('#nBody').value.trim(); if (!body) return $('#nBody').focus();
    const who = author() || await askAuthor();
    await api('/api/notes', { method: 'POST', body: { contact_id: c.id, body, author: who, job_id: $('#nJob')?.value ? Number($('#nJob').value) : null } });
    toast('Note saved'); openContact(c.id, 'notes');
  };
  $('#nSave').onclick = save;
  $('#nBody').onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save(); };
  $('#nWho').onclick = async (e) => { e.preventDefault(); const draft = $('#nBody').value; await askAuthor(); await openContact(c.id, 'notes'); $('#nBody').value = draft; };
  $$('#slideBody [data-tpl]').forEach((b) => b.onclick = () => {
    const ta = $('#nBody'); ta.value = (ta.value.trim() ? ta.value.trimEnd() + '\n\n' : '') + NOTE_TEMPLATES[Number(b.dataset.tpl)][1];
    ta.focus(); ta.setSelectionRange(ta.value.indexOf(':') + 2, ta.value.indexOf(':') + 2);
  });
  $('#slideBody').onclick = async (e) => {
    const el = e.target.closest('[data-note]'); if (!el) return;
    const id = Number(el.dataset.note);
    if (e.target.closest('[data-npin]')) {
      await api(`/api/notes/${id}`, { method: 'POST', body: { pinned: !el.classList.contains('is-pinned') } }); return openContact(c.id, 'notes');
    }
    if (e.target.closest('[data-ndel]')) {
      if (!(await confirmDialog('Delete this note?', 'It can\'t be brought back.', { ok: 'Delete', danger: true }))) return;
      await api(`/api/notes/${id}`, { method: 'DELETE' }); return openContact(c.id, 'notes');
    }
    if (e.target.closest('[data-nedit]')) {
      const txt = el.querySelector('.txt'); if (txt.querySelector('textarea')) return;
      const old = txt.textContent;
      txt.innerHTML = `<textarea class="input" style="min-height:120px">${esc(old)}</textarea><div class="row" style="margin-top:6px;justify-content:flex-end"><button class="btn sm" data-ncancel>Cancel</button><button class="btn primary sm" data-nsave>Save</button></div>`;
      txt.querySelector('textarea').focus();
      txt.querySelector('[data-ncancel]').onclick = () => { txt.textContent = old; };
      txt.querySelector('[data-nsave]').onclick = async () => { await api(`/api/notes/${id}`, { method: 'POST', body: { body: txt.querySelector('textarea').value } }); openContact(c.id, 'notes'); };
    }
  };
}

const pinnedHtml = (notes) => {
  const p = notes.filter((n) => n.pinned).slice(0, 3);
  return p.length ? `<div class="pinned">${p.map((n) => `<div class="p">${icon('pushpin')}<span>${esc(n.body.length > 220 ? n.body.slice(0, 217) + '…' : n.body)}</span></div>`).join('')}</div>` : '';
};

// ---------------------------------------------------------------- jobs
const ymdUTC = (s) => new Date(`${s}T12:00:00Z`);
function dateChip(j, late = false) {
  if (!j.date) return '<div class="datechip none"><div class="m">Date</div><div class="d">?</div><div class="w">not set</div></div>';
  const d = ymdUTC(j.date);
  return `<div class="datechip ${late ? 'late' : ''}"><div class="m">${d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })}</div><div class="d">${d.getUTCDate()}</div><div class="w">${d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })}</div></div>`;
}
const scopeLine = (j) => (j.scope || '').split('\n').map((s) => s.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean).slice(0, 3).join(' · ');

function jobRow(j, { who = true, late = false } = {}) {
  const line = scopeLine(j);
  return `<div class="job" data-job="${j.id}">${dateChip(j, late)}<div class="body">
      <div class="t"><span class="nm">${esc(j.title || 'Job')}</span>${j.status !== 'open' ? `<span class="pill ${j.status === 'done' ? 'paid' : 'plain'}">${j.status === 'done' ? 'Done' : 'Cancelled'}</span>` : ''}
        ${j.time ? `<span class="faint small">${esc(j.time)}</span>` : ''}${j.days > 1 ? `<span class="faint small">${j.days} days</span>` : ''}</div>
      <div class="sub">${who ? `<span>${icon('contacts')}${esc(j.contact_name || j.company || fmtPhone(j.phone))}</span>` : ''}${j.address ? `<span>${icon('pin')}${esc(j.address)}</span>` : ''}</div>
      ${line ? `<div class="scope clip1">${esc(line)}</div>` : ''}
      <div class="row" style="gap:6px;margin-top:6px"><span class="has ${j.scope ? 'on' : ''}">Scope</span><span class="has ${j.measurements ? 'on' : ''}">Measurements</span><span class="has ${j.materials ? 'on' : ''}">Materials</span>${j.note_count ? `<span class="has on">${j.note_count} note${j.note_count > 1 ? 's' : ''}</span>` : ''}</div></div>
    <div class="right">${j.price != null ? `<b>${usd(j.price, false)}</b>` : ''}${j.estimate_number ? `<div class="faint small">Estimate #${esc(j.estimate_number)}</div>` : ''}</div></div>`;
}

function jobsTabHtml(c, jobs, docs) {
  const linked = new Set(jobs.map((j) => j.estimate_id).filter(Boolean));
  const fromEst = docs.filter((d) => d.kind === 'estimate' && d.status === 'ACCEPTED' && !linked.has(d.id));
  return `<div class="row" style="margin-bottom:12px;gap:8px"><button class="btn primary sm" data-job-new="${c.id}">${icon('plus')}New job</button>
      ${fromEst.map((d) => `<button class="btn sm" data-job-est="${esc(d.id)}">${icon('calendar')}Schedule estimate #${esc(d.number)} (${usd(d.total, false)})</button>`).join('')}</div>
    ${jobs.length ? `<div class="card"><div class="card-b flush">${jobs.map((j) => jobRow(j, { who: false })).join('')}</div></div>`
      : `<div class="empty">${icon('calendar')}<div>No jobs yet. Add one to put it on the schedule with the scope, measurements and materials.</div></div>`}`;
}

/** Job editor: pass a job id, or a draft object (contact_id required) for a new job. */
async function openJob(idOrDraft) {
  const j = typeof idOrDraft === 'number' ? await api('/api/jobs/' + idOrDraft) : { status: 'open', days: 1, notes: [], title: '', date: '', time: '', address: '', scope: '', measurements: '', materials: '', price: null, ...idOrDraft };
  const { contact: c, docs } = await api('/api/contacts/' + j.contact_id);
  const ests = docs.filter((d) => d.kind === 'estimate');
  const isNew = !j.id;
  const sec = (k, label, ph, ic) => `<label class="field"><span>${icon(ic)}${label}</span><textarea class="input" id="j_${k}" placeholder="${esc(ph)}">${esc(j[k] ?? '')}</textarea></label>`;
  modal.open(`${modalHead(isNew ? 'New job' : (j.title || 'Job'), isNew ? '' : (j.status === 'open' ? (j.date ? fmtDate(j.date) : 'Not scheduled yet') : j.status === 'done' ? 'Done' : 'Cancelled'))}
    <div class="modal-b stack job-sec" style="gap:12px">
      <div class="row small" style="gap:14px"><a href="#" data-jc="${c.id}">${icon('contacts')} ${esc(displayName(c))}</a>${c.phone ? `<span class="muted">${esc(fmtPhone(c.phone))}</span>` : ''}</div>
      <div class="form-grid job-grid" style="grid-template-columns:minmax(0,2fr) minmax(0,1.1fr) minmax(0,.9fr) minmax(0,.6fr)">
        <label class="field"><span>What's the job</span><input class="input" id="j_title" value="${esc(j.title)}" placeholder="e.g. Replace back door" ${isNew ? 'autofocus' : ''}></label>
        <label class="field"><span>Date</span><input class="input" id="j_date" type="date" value="${esc(j.date ?? '')}"></label>
        <label class="field"><span>Time</span><input class="input" id="j_time" value="${esc(j.time)}" placeholder="8am"></label>
        <label class="field"><span>Days</span><input class="input" id="j_days" type="number" min="1" max="60" value="${j.days || 1}"></label></div>
      <div class="form-grid job-grid" style="grid-template-columns:minmax(0,2fr) minmax(0,.8fr) minmax(0,1.2fr)">
        <label class="field"><span>Address</span><input class="input" id="j_address" value="${esc(j.address || c.address || '')}"></label>
        <label class="field"><span>Price</span><input class="input" id="j_price" type="number" step="0.01" min="0" value="${j.price ?? ''}"></label>
        <label class="field"><span>Wave estimate</span><select class="input" id="j_est"><option value="">None</option>${ests.map((d) => `<option value="${esc(d.id)}" ${d.id === j.estimate_id ? 'selected' : ''}>#${esc(d.number)} · ${usd(d.total, false)} · ${esc(d.status.toLowerCase())}</option>`).join('')}</select></label></div>
      ${sec('scope', 'Scope of work', 'What we\'re doing, line by line', 'file')}
      ${sec('measurements', 'Measurements', 'e.g. Door opening 36 x 80 in. Fence run about 60 ft.', 'ruler')}
      ${sec('materials', 'Materials', 'e.g. 10 sheets plywood, 2 gallons primer', 'box')}
      ${isNew ? '' : `<div class="field"><span>${icon('note')}Job notes</span>
        <div class="stack" style="gap:8px">${j.notes.map((n) => `<div class="note"><div class="meta"><b>${esc(n.author || 'Someone')}</b><span>${fmtFull(n.created_at)}</span></div><div class="txt">${esc(n.body)}</div></div>`).join('')}
          <div class="row" style="flex-wrap:nowrap;align-items:flex-end"><textarea class="input" id="j_note" placeholder="Add a note to this job…" style="min-height:60px"></textarea><button class="btn sm" id="jNote">Add</button></div></div></div>`}
    </div>
    <div class="modal-f">${isNew ? '' : `<button class="btn ghost" id="jDel">${icon('trash')}Delete</button>`}<span class="spacer"></span>
      ${!isNew && j.status === 'open' ? `<button class="btn" id="jOrder">${icon('truck')}Order materials</button>` : ''}${!isNew && j.status === 'open' ? `<button class="btn" id="jDone">${icon('check')}Mark done</button>` : ''}${!isNew && j.status !== 'open' ? '<button class="btn" id="jReopen">Reopen</button>' : ''}
      <button class="btn" data-close>Cancel</button><button class="btn primary" id="jSave">${isNew ? 'Add to schedule' : 'Save'}</button></div>`, { wide: true });

  const fields = () => ({
    id: j.id, contact_id: j.contact_id, title: $('#j_title').value, date: $('#j_date').value, time: $('#j_time').value, days: Number($('#j_days').value) || 1,
    address: $('#j_address').value, price: $('#j_price').value, estimate_id: $('#j_est').value, scope: $('#j_scope').value,
    measurements: $('#j_measurements').value, materials: $('#j_materials').value,
  });
  const refresh = () => { if (current?.id === j.contact_id) openContact(j.contact_id, 'jobs'); if (['schedule', 'home', 'money'].includes(pageName())) route(); };
  const save = async (extra = {}) => api('/api/jobs', { method: 'POST', body: { ...fields(), ...extra } });

  $('[data-jc]').onclick = (e) => { e.preventDefault(); modal.close(); openContact(c.id, 'jobs'); };
  $('#jSave').onclick = async () => {
    if (!$('#j_title').value.trim()) { $('#j_title').focus(); return toast('Give the job a name', 'error'); }
    const r = await save(); modal.close(); toast(isNew ? (r.date ? `Added to the schedule for ${fmtDate(r.date)}` : 'Job added (no date yet)') : 'Job saved'); refresh();
  };
  $('#jNote') && ($('#jNote').onclick = async () => {
    const body = $('#j_note').value.trim(); if (!body) return;
    await save(); // keep any edits made above
    await api('/api/notes', { method: 'POST', body: { contact_id: j.contact_id, job_id: j.id, body, author: author() } });
    openJob(j.id);
  });
  $('#jOrder') && ($('#jOrder').onclick = async () => {
    const r = await save(); // keep any edits made above
    askSuppliers({ job: { ...r, id: j.id } });
  });
  $('#jReopen') && ($('#jReopen').onclick = async () => { await save({ status: 'open' }); toast('Job reopened'); openJob(j.id); refresh(); });
  $('#jDel') && ($('#jDel').onclick = async () => {
    if (!(await confirmDialog('Delete this job?', 'Its scope, measurements and materials are deleted. Notes on it stay on the customer.', { ok: 'Delete job', danger: true }))) return openJob(j.id);
    await api('/api/jobs/' + j.id, { method: 'DELETE' }); toast('Job deleted'); refresh();
  });
  $('#jDone') && ($('#jDone').onclick = async () => {
    const r = await save({ status: 'done' });
    toast('Nice. Job marked done');
    // Offer the invoice when the job came from an accepted estimate that isn't billed yet.
    if (r.estimate_number) {
      const m = await api('/api/money');
      const todo = m.booked_not_invoiced.find((d) => d.id === r.estimate_id && !d.draft_invoice);
      if (todo && await confirmDialog('Draft the invoice?', `Create a draft invoice in Wave from estimate #${esc(r.estimate_number)} (${usd(todo.total)}). It is <b>not</b> sent to the customer until you send it.`, { ok: 'Create draft invoice' })) {
        const inv = await api('/api/wave/draft-invoice', { method: 'POST', body: { estimate: r.estimate_number } });
        toast(`Draft invoice #${inv.invoice.invoiceNumber} created in Wave`);
      }
    }
    modal.close(); refresh();
  });
}

async function newJob(contactId) {
  if (!contactId) contactId = await pickContact('New job: who is it for?');
  return openJob({ contact_id: contactId });
}

// ---------------------------------------------------------------- schedule page
function dayLabel(ymd, t) {
  const d = ymdUTC(ymd), diff = Math.round((d - ymdUTC(t)) / 86400000);
  const name = d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
  return diff === 0 ? `Today · ${name}` : diff === 1 ? `Tomorrow · ${name}` : name;
}
function jobList(list, t, { late = false, byDay = true } = {}) {
  let last = '';
  return list.map((j) => {
    const head = byDay && j.date && j.date !== last ? `<div class="daylabel">${dayLabel(j.date, t)}</div>` : '';
    last = j.date;
    return head + jobRow(j, { late });
  }).join('');
}

async function renderSchedule(token) {
  const [s, m, all] = await Promise.all([api('/api/schedule'), api('/api/money'), api('/api/jobs?status=all')]);
  if (token !== renderToken) return;
  setTop('Schedule', 'Upcoming jobs, week by week', `<button class="btn primary" data-job-new>${icon('plus')}New job</button>`);
  const linked = new Set(all.map((j) => j.estimate_id).filter(Boolean));
  const unsched = m.booked_not_invoiced.filter((d) => !linked.has(d.id) && d.contact_id);
  const card = (title, meta, body) => `<div class="card"><div class="card-h"><h2>${title}</h2><span class="meta">${meta}</span></div><div class="card-b flush">${body}</div></div>`;
  const total = (l) => l.reduce((x, j) => x + (j.price || 0), 0);
  const metaFor = (l) => `${l.length} job${l.length === 1 ? '' : 's'}${total(l) ? ` · ${usd(total(l), false)}` : ''}`;
  const any = s.overdue.length + s.this_week.length + s.next_week.length + s.later.length + s.unscheduled.length;
  $('#page').innerHTML = `<div class="stack">
    ${s.overdue.length ? card('<span class="bad">Past due</span>', 'still open: mark done or move the date', jobList(s.overdue, s.today, { late: true })) : ''}
    ${card('This week', s.this_week.length ? metaFor(s.this_week) : `through ${fmtDate(s.week_end)}`, s.this_week.length ? jobList(s.this_week, s.today) : '<div class="empty small">Nothing scheduled for the rest of this week.</div>')}
    ${card('Next week', s.next_week.length ? metaFor(s.next_week) : '', s.next_week.length ? jobList(s.next_week, s.today) : '<div class="empty small">Nothing scheduled next week yet.</div>')}
    ${s.later.length ? card('Later', metaFor(s.later), jobList(s.later, s.today)) : ''}
    ${s.unscheduled.length ? card('Needs a date', metaFor(s.unscheduled), jobList(s.unscheduled, s.today, { byDay: false })) : ''}
    ${unsched.length ? card('Accepted estimates not on the schedule', `${unsched.length} · ${usd(unsched.reduce((x, d) => x + d.total, 0), false)}`,
      unsched.slice().reverse().map((d) => `<div class="list-item" style="cursor:default"><span class="kind-ic">${icon('file')}</span><div class="body"><div class="t"><a href="#" class="nm" data-cid="${d.contact_id}">${esc(d.contact_name || d.customer_name)}</a><span class="faint small">#${esc(d.number)} · ${usd(d.total, false)}</span><span class="when">accepted ${ago(d.days_since_accepted)}</span></div>
        <div class="muted small clip1">${esc(d.items)}</div></div><button class="btn sm" data-job-est="${esc(d.id)}">${icon('calendar')}Schedule</button></div>`).join('')) : ''}
    ${s.done.length ? `<details class="card"><summary class="card-h" style="cursor:pointer"><h2>Finished in the last 2 weeks</h2><span class="meta">${metaFor(s.done)}</span></summary><div class="card-b flush">${jobList(s.done, s.today, { byDay: false })}</div></details>` : ''}
    ${!any && !unsched.length ? `<div class="empty">${icon('calendar')}<div>No jobs yet. Open a customer and add one under Jobs, or schedule an accepted estimate.</div></div>` : ''}
  </div>`;
}

// ---------------------------------------------------------------- suppliers
const sstate = { q: '', material: '' };
const supName = (s) => s.company || displayName(s);
const PREFERS = { sms: 'Text', email: 'Email', call: 'Call' };

async function renderSuppliers(token) {
  const mats = await api('/api/suppliers/materials');
  if (token !== renderToken) return;
  setTop('Suppliers', 'The people you buy from', `<button class="btn" data-sup-edit>${icon('plus')}<span class="hide-sm">Add supplier</span></button>
    <button class="btn primary" data-sup-ask>${icon('send')}Ask for prices</button>`);
  const used = mats.filter((m) => m.count);
  $('#page').innerHTML = `
    <div class="row" style="margin-bottom:12px">
      <div style="position:relative;flex:1;min-width:220px;max-width:380px"><input class="input" id="sq" placeholder="Search name, material, town…" value="${esc(sstate.q)}" style="padding-left:32px">
        <span style="position:absolute;left:10px;top:9px;color:var(--text-3)">${icon('search')}</span></div>
      ${used.length ? `<div class="chips" id="smat"><button class="chip ${sstate.material ? '' : 'on'}" data-m="">All</button>${used.map((m) => `<button class="chip ${sstate.material.toLowerCase() === m.name.toLowerCase() ? 'on' : ''}" data-m="${esc(m.name)}">${esc(m.name)} <span class="faint">${m.count}</span></button>`).join('')}</div>` : ''}
    </div>
    <div class="sup-grid" id="sgrid"></div>`;
  let t; $('#sq').oninput = () => { clearTimeout(t); t = setTimeout(() => { sstate.q = $('#sq').value; loadSupplierCards(); }, 200); };
  $('#smat') && ($('#smat').onclick = (e) => {
    const b = e.target.closest('[data-m]'); if (!b) return;
    sstate.material = b.dataset.m; $$('#smat .chip').forEach((x) => x.classList.toggle('on', x === b)); loadSupplierCards();
  });
  await loadSupplierCards();
}

async function loadSupplierCards() {
  const list = await api('/api/suppliers?' + new URLSearchParams({ q: sstate.q, material: sstate.material }));
  const filtered = sstate.q || sstate.material;
  $('#sgrid').innerHTML = list.map(supplierCard).join('') || `<div class="empty" style="grid-column:1/-1">${icon('truck')}<div>${filtered
    ? 'No suppliers match.' : 'No suppliers yet. Add the shops you buy materials from, so you can ask them for prices from here.'}</div>
    ${filtered ? '' : `<button class="btn primary" data-sup-edit style="margin-top:10px">${icon('plus')}Add supplier</button>`}</div>`;
}

function supplierCard(s) {
  const person = displayName(s) !== supName(s) ? displayName(s) : '';
  const last = s.last ? `<div class="sup-last small"><b>${s.last.direction === 'in' ? 'They' : 'You'}:</b> ${esc(msgText(s.last.body, s.last.kind) || '').replace(/\s+/g, ' ').slice(0, 110)}<span class="faint"> · ${fmtWhen(s.last.at)}</span></div>` : '';
  return `<div class="card sup"><div class="card-b stack" style="gap:10px">
    <div class="person" data-cid="${s.id}" style="cursor:pointer">${avatar(supName(s))}<div style="min-width:0;flex:1"><div class="nm clip1">${esc(supName(s))}</div><div class="sb clip1">${esc([person, s.prefers !== 'sms' ? `prefers ${PREFERS[s.prefers].toLowerCase()}` : ''].filter(Boolean).join(' · '))}</div></div>
      ${s.delivers ? `<span class="has on" title="They deliver">${icon('truck')}Delivers</span>` : ''}</div>
    ${s.carries.length ? `<div>${s.carries.map((m) => `<span class="tag">${esc(m)}</span>`).join('')}</div>` : ''}
    <div class="sup-facts small muted">${[s.phone && `<span>${icon('phone')}${esc(fmtPhone(s.phone))}</span>`, s.email && `<span class="clip1">${icon('email')}${esc(s.email)}</span>`,
      s.address && `<span>${icon('pin')}${esc(s.address)}</span>`, s.hours && `<span>${icon('clock')}${esc(s.hours)}</span>`, s.account_no && `<span>${icon('file')}Acct ${esc(s.account_no)}</span>`].filter(Boolean).join('')}</div>
    ${last}
    <div class="row" style="gap:6px">
      ${s.phone ? `<button class="btn sm" data-sup-ask="${s.id}" data-ch="sms" ${s.sms_opt_out ? 'disabled' : ''}>${icon('sms')}Text</button>` : ''}
      ${s.email ? `<button class="btn sm" data-sup-ask="${s.id}" data-ch="email">${icon('email')}Email</button>` : ''}
      ${s.phone ? `<a class="btn sm" href="tel:${esc(s.phone)}" title="Calls with your default phone app">${icon('phone')}Call</a>` : ''}
      <span class="spacer"></span>
      ${s.website ? `<a class="btn ghost sm icon" href="${esc(/^https?:\/\//i.test(s.website) ? s.website : 'https://' + s.website)}" target="_blank" rel="noopener" title="Website">${icon('external')}</a>` : ''}
      <button class="btn ghost sm icon" data-sup-edit="${s.id}" title="Edit">${icon('edit')}</button>
    </div></div></div>`;
}

async function editSupplier(id) {
  const s = id ? (await api('/api/contacts/' + id)).supplier : { carries: [], prefers: 'sms', delivers: false };
  const mats = await api('/api/suppliers/materials');
  const v = (k) => esc(s[k] ?? '');
  modal.open(`${modalHead(id ? `Edit ${supName(s)}` : 'Add supplier')}<form id="supForm"><div class="modal-b stack" style="gap:12px">
    <div class="form-grid">
      <label class="field"><span>Company</span><input class="input" name="company" value="${v('company')}" placeholder="e.g. Main Street Lumber" autofocus></label>
      <label class="field"><span>Contact person</span><input class="input" name="first_name" value="${esc(`${s.first_name ?? ''} ${s.last_name ?? ''}`.trim())}" placeholder="Who you talk to (optional)"></label>
      <label class="field"><span>Phone</span><input class="input" name="phone" inputmode="tel" value="${esc(fmtPhone(s.phone))}"></label>
      <label class="field"><span>Email</span><input class="input" name="email" type="email" value="${v('email')}"></label>
      <label class="field"><span>Yard address</span><input class="input" name="address" value="${v('address')}"></label>
      <label class="field"><span>Hours</span><input class="input" name="hours" value="${v('hours')}" placeholder="e.g. M-F 7-4, Sat 7-12"></label>
      <label class="field"><span>Account #</span><input class="input" name="account_no" value="${v('account_no')}"></label>
      <label class="field"><span>Website</span><input class="input" name="website" value="${v('website')}"></label></div>
    <label class="field"><span>What they carry</span><input class="input" name="carries" id="supCarries" value="${esc(s.carries.join(', '))}" placeholder="Lumber, Paint, Fasteners">
      <div class="chips" id="supMatChips" style="margin-top:6px">${mats.map((m) => `<button type="button" class="chip" data-m="${esc(m.name)}">${esc(m.name)}</button>`).join('')}</div></label>
    <div class="row" style="gap:18px"><label class="check"><input type="checkbox" name="delivers" ${s.delivers ? 'checked' : ''}>They deliver</label>
      <span class="row" style="gap:8px"><span class="muted small">Best way to reach them</span><select class="input" name="prefers" style="width:auto">${Object.entries(PREFERS).map(([k, l]) => `<option value="${k}" ${s.prefers === k ? 'selected' : ''}>${l}</option>`).join('')}</select></span></div>
    <label class="field"><span>Notes</span><textarea class="input" name="notes" placeholder="Prices, minimums, delivery fees, who to ask for…">${v('notes')}</textarea></label>
  </div><div class="modal-f">${id ? `<button class="btn ghost" type="button" id="supRemove">${icon('trash')}Remove</button>` : ''}<span class="spacer"></span>
    <button class="btn" type="button" data-close>Cancel</button><button class="btn primary">${id ? 'Save' : 'Add supplier'}</button></div></form>`);
  const syncChips = () => { const have = splitTags($('#supCarries').value).map((x) => x.toLowerCase()); $$('#supMatChips .chip').forEach((c) => c.classList.toggle('on', have.includes(c.dataset.m.toLowerCase()))); };
  syncChips(); $('#supCarries').oninput = syncChips;
  $('#supMatChips').onclick = (e) => {
    const b = e.target.closest('[data-m]'); if (!b) return;
    const list = splitTags($('#supCarries').value); const i = list.findIndex((x) => x.toLowerCase() === b.dataset.m.toLowerCase());
    i >= 0 ? list.splice(i, 1) : list.push(b.dataset.m); $('#supCarries').value = list.join(', '); syncChips();
  };
  $('#supForm').onsubmit = async (e) => {
    e.preventDefault(); const f = new FormData(e.target);
    const [first, ...rest] = String(f.get('first_name')).trim().split(/\s+/);
    const body = { id, first_name: first || '', last_name: rest.join(' '), carries: splitTags(f.get('carries')), delivers: !!f.get('delivers') };
    for (const k of ['company', 'phone', 'email', 'address', 'hours', 'account_no', 'website', 'prefers', 'notes']) body[k] = f.get(k);
    const r = await api('/api/suppliers', { method: 'POST', body });
    modal.close(); toast(id ? 'Supplier saved' : `${supName(r)} added to suppliers`);
    if (pageName() === 'suppliers') route(); if (current?.id === r.id) openContact(r.id);
  };
  $('#supRemove') && ($('#supRemove').onclick = async () => {
    if (!(await confirmDialog(`Remove ${esc(supName(s))} from suppliers?`, 'They come off the Suppliers list. Their contact, texts and notes are kept.', { ok: 'Remove', danger: true }))) return editSupplier(id);
    await api('/api/suppliers/' + id, { method: 'DELETE' }); toast('Removed from suppliers'); if (pageName() === 'suppliers') route(); if (current?.id === id) openContact(id);
  });
}

// The message a supplier gets for "price and availability on …".
function orderText({ need, mode, address, date, one }) {
  const me = author().split(/\s+/)[0];
  const greet = one ? `Hi ${one.first_name || 'there'}` : 'Hi {{first_name|there}}';
  const items = need.split('\n').map((l) => l.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean);
  const ask = !items.length ? 'Can I get a price and availability on '
    : items.length === 1 ? `Can I get a price and availability on ${items[0].replace(/[.?]$/, '')}?`
      : `Can I get a price and availability on:\n${items.map((i) => `- ${i}`).join('\n')}`;
  const when = date ? fmtDate(date).replace(/, \d{4}$/, '') : '';
  const how = mode === 'pickup' ? `We'd pick up${when ? ` ${new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })}, ${when}` : ''}.`
    : `Delivered${address ? ` to ${address}` : ''}${when ? `, needed by ${new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })}, ${when}` : ''}.`;
  return `${greet}, ${me ? `it's ${me} with` : 'this is'} ${APP.business}. ${ask}${items.length ? `\n${how} Thanks!` : ''}`;
}

/**
 * Text/email one or more suppliers. `ids` are pre-ticked; `job` (optional) fills in the
 * materials, address and date and logs the request on the job.
 */
async function askSuppliers({ ids = [], channel = 'auto', job = null } = {}) {
  const all = await api('/api/suppliers');
  if (!all.length) { toast('Add a supplier first'); return editSupplier(); }
  const words = (job?.materials || '').toLowerCase();
  const matches = (s) => s.carries.some((m) => words.includes(m.toLowerCase()) || words.includes(m.toLowerCase().replace(/s$/, '')));
  const picked = new Set(ids.length ? ids : job ? all.filter(matches).map((s) => s.id) : []);
  const list = [...all].sort((a, b) => (picked.has(b.id) - picked.has(a.id)) || (job ? matches(b) - matches(a) : 0));
  const single = ids.length === 1 && !job;
  modal.open(`${modalHead(single ? `Message ${supName(all.find((s) => s.id === ids[0]))}` : job ? `Order materials: ${job.title || 'job'}` : 'Ask suppliers for prices')}
    <div class="modal-b stack" style="gap:12px">
      <div class="field"><span>Send to</span><div class="sup-pick" id="spPick">${list.map((s) => `<label class="check"><input type="checkbox" value="${s.id}" ${picked.has(s.id) ? 'checked' : ''}>
        <span><b>${esc(supName(s))}</b> <span class="faint small">${esc(s.carries.slice(0, 4).join(', '))}${!s.phone ? ' · email only' : !s.email ? '' : ` · prefers ${PREFERS[s.prefers].toLowerCase()}`}</span></span></label>`).join('')}</div></div>
      <div class="row"><span class="muted small">Send by</span><div class="seg" id="spCh">${[['auto', 'Their preference'], ['sms', 'Text'], ['email', 'Email']].map(([k, l]) => `<button type="button" data-ch="${k}" class="${channel === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <details class="sup-helper" ${single ? '' : 'open'}><summary class="small muted" style="cursor:pointer">Fill in a price request</summary>
        <div class="stack" style="gap:10px;margin-top:10px">
          <label class="field"><span>What you need (one per line)</span><textarea class="input" id="spNeed" placeholder="10 sheets 3/4 plywood&#10;2 gallons white primer" style="min-height:70px">${esc(job?.materials ?? '')}</textarea></label>
          <div class="form-grid" style="grid-template-columns:auto minmax(0,2fr) minmax(0,1fr)">
            <label class="field"><span>Delivery</span><div class="seg" id="spMode"><button type="button" class="on" data-mode="deliver">Deliver</button><button type="button" data-mode="pickup">Pick up</button></div></label>
            <label class="field" id="spAddrWrap"><span>Deliver to</span><input class="input" id="spAddr" value="${esc(job?.address ?? '')}"></label>
            <label class="field"><span>Needed by</span><input class="input" id="spDate" type="date" value="${esc(job?.date ?? '')}"></label></div>
        </div></details>
      <label class="field" id="spSubjWrap" hidden><span>Email subject</span><input class="input" id="spSubj"></label>
      <label class="field"><span>Message</span><textarea class="input" id="spBody" style="min-height:130px"></textarea></label>
      <div class="faint small" id="spHint"></div>
    </div>
    <div class="modal-f"><span class="faint small" id="spCount"></span><span class="spacer"></span><button class="btn" data-close>Cancel</button><button class="btn primary" id="spSend">${icon('send')}Send</button></div>`, { wide: true });

  let ch = channel, mode = 'deliver', edited = false;
  const chosen = () => $$('#spPick input:checked').map((x) => all.find((s) => s.id === Number(x.value)));
  const howFor = (s) => ch === 'sms' ? (s.phone ? 'sms' : null) : ch === 'email' ? (s.email ? 'email' : null) : s.prefers === 'email' ? (s.email ? 'email' : 'sms') : (s.phone ? 'sms' : 'email');
  const fill = () => {
    const sel = chosen();
    if (!edited) {
      const need = $('#spNeed').value;
      $('#spBody').value = single && !need.trim() ? `Hi ${sel[0]?.first_name || 'there'}, ${author() ? `it's ${author().split(/\s+/)[0]} with` : 'this is'} ${APP.business}. `
        : orderText({ need, mode, address: $('#spAddr').value.trim(), date: $('#spDate').value, one: sel.length === 1 ? sel[0] : null });
    }
    const items = splitTags($('#spNeed').value.replace(/\n/g, ',')).map((i) => i.replace(/^\s*[-•*]\s*/, ''));
    if (!$('#spSubj').dataset.edited) $('#spSubj').value = items.length ? `Price & availability: ${items.slice(0, 3).join(', ')}${items.length > 3 ? '…' : ''}` : `Question from ${APP.business}`;
    const hows = sel.map(howFor);
    $('#spSubjWrap').hidden = !hows.includes('email');
    const none = sel.filter((s, i) => !hows[i]);
    $('#spCount').textContent = sel.length ? `${hows.filter((h) => h === 'sms').length} by text · ${hows.filter((h) => h === 'email').length} by email${none.length ? ` · ${none.length} can't (no ${ch === 'sms' ? 'phone' : 'email'})` : ''}` : 'Pick who to send to';
    $('#spHint').textContent = /\{\{\s*first_name/.test($('#spBody').value) ? '{{first_name|there}} becomes each supplier\'s name.' : 'Replies show up on their page and in the Inbox.';
  };
  $('#spPick').onchange = fill;
  $('#spCh').onclick = (e) => { const b = e.target.closest('[data-ch]'); if (!b) return; ch = b.dataset.ch; $$('#spCh button').forEach((x) => x.classList.toggle('on', x === b)); fill(); };
  $('#spMode').onclick = (e) => { const b = e.target.closest('[data-mode]'); if (!b) return; mode = b.dataset.mode; $$('#spMode button').forEach((x) => x.classList.toggle('on', x === b)); $('#spAddrWrap').hidden = mode === 'pickup'; fill(); };
  for (const el of ['#spNeed', '#spAddr', '#spDate']) $(el).oninput = fill;
  $('#spBody').oninput = () => { edited = true; fill(); };
  $('#spSubj').oninput = () => { $('#spSubj').dataset.edited = '1'; };
  fill();
  setTimeout(() => (single ? $('#spBody') : ($('#spNeed').value ? $('#spBody') : $('#spNeed'))).focus(), 40);

  $('#spSend').onclick = async () => {
    const sel = chosen(); const body = $('#spBody').value.trim();
    if (!sel.length) return toast('Pick at least one supplier', 'error');
    if (!body) return toast('Write the message first', 'error');
    const names = sel.map((s) => `<b>${esc(supName(s))}</b> (${howFor(s) === 'email' ? 'email' : howFor(s) === 'sms' ? 'text' : 'skipped'})`).join(', ');
    const saved = { body, subj: $('#spSubj').value };
    if (!(await confirmDialog(`Send to ${sel.length} supplier${sel.length > 1 ? 's' : ''}?`, names, { ok: 'Send' }))) {
      // The confirm replaced this window; reopen it with what was typed.
      await askSuppliers({ ids: sel.map((s) => s.id), channel: ch, job });
      $('#spBody').value = saved.body; $('#spSubj').value = saved.subj; $('#spBody').dispatchEvent(new Event('input')); return;
    }
    const r = await api('/api/suppliers/message', { method: 'POST', body: { ids: sel.map((s) => s.id), channel: ch, subject: saved.subj, body, job_id: job?.id ?? null, author: author() } });
    toast(`${r.queued.length} message${r.queued.length === 1 ? '' : 's'} queued${r.skipped.length ? `. Skipped: ${r.skipped.map((x) => `${x.name} (${x.reason})`).join(', ')}` : ''}`, r.skipped.length ? 'error' : '');
    if (pageName() === 'suppliers') loadSupplierCards();
    if (current && sel.some((s) => s.id === current.id)) openContact(current.id, 'activity');
  };
}

// ---------------------------------------------------------------- settings
// Shown on Home until the required steps are done.
function setupCard(s) {
  const steps = [
    ['Your business details', s.done.business, 'Your name and address, used in messages and emails.'],
    ['Wave', s.done.wave, 'Brings in customers, estimates and invoices. Needs the Wave Pro plan.'],
    ['Email', s.done.email, 'Optional. Send and receive from your own address.'],
    ['Texting', s.done.sms, 'Optional. By hand from any phone or app, or automatic with Twilio.'],
  ];
  if (s.done.business && s.done.wave) return '';
  return `<div class="card" style="margin-bottom:16px"><div class="card-h"><h2>Finish setting up</h2><span class="right"><a href="#settings" class="small">Open Settings ${icon('arrow')}</a></span></div>
    <div class="card-b flush">${steps.map(([t, done, why]) => `<div class="list-item" data-href="#settings"><span class="kind-ic">${icon(done ? 'check' : 'clock')}</span>
      <div class="body"><div class="t"><span class="nm">${t}</span><span class="pill ${done ? 'paid' : 'plain'} small">${done ? 'Done' : 'To do'}</span></div><div class="muted small">${why}</div></div></div>`).join('')}</div></div>`;
}

async function renderSettings(token) {
  const s = await api('/api/setup');
  if (token !== renderToken) return;
  setTop('Settings', 'Saved on this computer', `<a class="btn" href="https://github.com/dookofcards/hometown-crm/blob/main/docs/connections.md" target="_blank" rel="noopener">${icon('external')}Setup guides</a>`);
  const b = s.business;
  const zones = [...new Set([s.timezone, ...(Intl.supportedValuesOf?.('timeZone') ?? []).filter((z) => z.startsWith('America/') || z === 'Pacific/Honolulu')])];
  const field = (label, name, value, extra = '') => `<label class="field"><span>${label}</span><input class="input" name="${name}" value="${esc(value ?? '')}" ${extra}></label>`;
  const secret = (label, name) => field(label, name, '', 'type="password" autocomplete="off" required');
  const card = (title, pill, body) => `<div class="card"><div class="card-h"><h2>${title}</h2><span class="meta">${pill}</span></div><div class="card-b">${body}</div></div>`;
  const state = (on, text) => `<span class="pill ${on ? 'paid' : 'plain'}">${esc(text)}</span>`;
  const link = (url, text) => `<a href="${url}" target="_blank" rel="noopener">${text}</a>`;
  const connected = (what, text) => `<div class="row"><span>${text}</span><span class="spacer"></span><button class="btn sm" type="button" data-disconnect="${what}">Disconnect</button></div>`;

  const texting = {
    none: '<p class="muted small" style="margin:0">Texting is off. Everything else works without it.</p>',
    manual: `<p class="muted small" style="margin:0">Works with Google Voice, your cell phone or any other texting app. The CRM writes each text and puts it on the <b>Sent</b> page. You copy it, send it yourself, and mark it sent. Replies don't come in by themselves: use <b>Log a text they sent</b> on the customer's page, which also records STOP. Google Voice doesn't allow bulk texting, so don't use this for large campaigns.</p>`,
    twilio: s.twilio ? connected('twilio', `Texting from <b>${esc(fmtPhone(s.twilio.from))}</b>`) : `<form data-setup="twilio" class="stack" style="gap:12px">
      <p class="muted small" style="margin:0">Twilio gives you a number the CRM can text from. It's a paid service. US numbers must be registered for business texting (A2P 10DLC) in Twilio before carriers deliver your texts. The two values below are on your ${link('https://console.twilio.com', 'Twilio Console')} home page.</p>
      <div class="form-grid">${field('Account SID', 'accountSid', '', 'autocomplete="off" required placeholder="AC…"')}${secret('Auth Token', 'authToken')}</div>
      <div data-choose></div><div><button class="btn primary">Connect Twilio</button></div></form>`,
  };

  $('#page').innerHTML = `<div class="stack" style="max-width:820px">
    ${card('Your business', state(s.done.business, s.done.business ? 'Done' : 'Name and address needed'), `<form data-setup="business" class="stack" style="gap:12px">
      <div class="form-grid">${field('Business name', 'name', b.name || b.effectiveName, 'required')}${field('Short name for texts (optional)', 'shortName', b.shortName)}
        ${field('Your first name (optional)', 'ownerName', b.ownerName)}${field('Phone', 'phone', b.phone)}</div>
      ${field('Postal address, shown at the bottom of emails', 'address', b.address)}
      <div class="form-grid"><label class="field"><span>Country</span><select class="input" name="country"><option value="US" ${b.country === 'US' ? 'selected' : ''}>United States</option><option value="CA" ${b.country === 'CA' ? 'selected' : ''}>Canada</option></select></label>
        ${field('State or province', 'region', b.region, 'maxlength="2" placeholder="e.g. OH"')}
        <label class="field"><span>Timezone</span><select class="input" name="timezone">${zones.map((z) => `<option ${z === s.timezone ? 'selected' : ''}>${esc(z)}</option>`).join('')}</select></label></div>
      <div><button class="btn primary">Save</button></div></form>`)}

    ${card('Wave', state(s.wave, s.wave ? 'Connected' : 'Not connected'), s.wave ? connected('wave', `Connected to <b>${esc(s.wave.businessName)}</b>`) : `<form data-setup="wave" class="stack" style="gap:12px">
      <ol class="muted small" style="margin:0;padding-left:18px"><li>Sign in at ${link('https://developer.waveapps.com', 'developer.waveapps.com')} with your Wave login.</li>
        <li>Create an application. Any name works; for the redirect address use <code>http://localhost:3600</code>.</li>
        <li>Open it, create a <b>Full Access token</b>, and paste it here.</li></ol>
      <p class="faint small" style="margin:0">The token can read and change everything in your Wave account, so treat it like a password. Your business needs to be on the Wave Pro plan.</p>
      ${secret('Full Access token', 'token')}<div data-choose></div><div><button class="btn primary">Connect Wave</button></div></form>`)}

    ${card('Email', state(s.email, s.email ? 'Connected' : 'Optional'), s.email ? connected('email', `Sending from <b>${esc(s.email.user)}</b>`) : `<form data-setup="email" class="stack" style="gap:12px">
      <div class="form-grid"><label class="field"><span>Service</span><select class="input" name="service" id="emService"><option value="gmail">Gmail</option><option value="yahoo">Yahoo</option><option value="icloud">iCloud</option><option value="other">Other</option></select></label>
        ${field('Email address', 'user', '', 'type="email" required')}${secret('App password', 'password')}</div>
      <p class="muted small" style="margin:0" id="emHelp"></p>
      <div class="form-grid" id="emServers" hidden>${field('Outgoing server (SMTP)', 'smtpHost', '')}${field('SMTP port', 'smtpPort', '465')}${field('Incoming server (IMAP)', 'imapHost', '')}${field('IMAP port', 'imapPort', '993')}</div>
      <div><button class="btn primary">Connect email</button></div></form>`)}

    ${card('Texting', state(s.sms.ready, s.sms.automatic ? (s.sms.dryRun ? 'Test mode' : 'On') : s.sms.ready ? 'By hand' : 'Optional'), `<div class="stack" style="gap:12px">
      <div class="seg" id="smsSeg">${[['none', 'Off'], ['manual', 'By hand (Google Voice, cell phone…)'], ['twilio', 'Automatic (Twilio)']].map(([k, l]) => `<button type="button" data-p="${k}" class="${s.sms.provider === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div id="smsBody">${texting[s.sms.provider]}</div>
      ${s.sms.automatic ? `<div class="row"><label class="check"><input type="checkbox" id="testMode" ${s.sms.dryRun ? 'checked' : ''}>Test mode: prepare texts but don't send them</label></div>` : ''}</div>`)}

    ${card('Wording', '', `<form data-setup="wording" class="stack" style="gap:12px">
      <label class="field"><span>Terms on new estimates</span><textarea class="input" name="estimateTerms" style="min-height:130px">${esc(s.estimateTerms)}</textarea></label>
      <label class="field"><span>Line that asks for permission to text offers</span><textarea class="input" name="askLine" style="min-height:90px">${esc(s.askLine)}</textarea></label>
      <label class="field"><span>Email footer (blank = name, address and how to unsubscribe)</span><textarea class="input" name="emailFooter" style="min-height:60px">${esc(s.emailFooter)}</textarea></label>
      <p class="faint small" style="margin:0">Leave a box empty to go back to the standard wording. Follow-up messages are edited under Money, Auto follow-ups.</p>
      <div><button class="btn primary">Save wording</button></div></form>`)}

    ${card('Password', state(s.hasPassword, s.hasPassword ? 'On' : 'Off'), `<form data-setup="password" class="stack" style="gap:12px">
      <p class="muted small" style="margin:0">${s.hasPassword ? 'Changing it signs out every other browser.' : 'Without one, anyone using this computer can open the CRM.'}</p>
      <div class="form-grid">${s.hasPassword ? secret('Current password', 'current') : ''}${secret('New password (10 or more characters)', 'password')}</div>
      <div><button class="btn primary">${s.hasPassword ? 'Change password' : 'Set password'}</button></div></form>`)}
  </div>`;

  const refresh = async () => { await refreshStatus().catch(() => {}); route(); };
  const post = (what, body) => api('/api/setup/' + what, { method: 'POST', body });

  const wireForm = (form) => {
    form.onsubmit = async (e) => {
      e.preventDefault();
      const btn = form.querySelector('button.primary'); const label = btn.textContent;
      btn.disabled = true; btn.textContent = 'One moment…';
      try {
        const out = await post(form.dataset.setup, Object.fromEntries(new FormData(form)));
        if (out.choose) {
          const name = form.dataset.setup === 'wave' ? 'businessId' : 'from';
          form.querySelector('[data-choose]').innerHTML = `<label class="field"><span>Which one?</span><select class="input" name="${name}">${out.choose.map((o) => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('')}</select></label>`;
          return;
        }
        toast({ business: 'Saved', wording: 'Saved', password: 'Password saved', wave: 'Wave connected. Your customers are loading', email: 'Email connected', twilio: 'Twilio connected, in test mode' }[form.dataset.setup]);
        await refresh();
      } catch { /* api() already showed why */ } finally { btn.disabled = false; btn.textContent = label; }
    };
  };
  $$('#page form[data-setup]').forEach(wireForm);

  if ($('#emService')) {
    const help = {
      gmail: `Not your normal password. Turn on 2-Step Verification, then make an ${link('https://myaccount.google.com/apppasswords', 'app password')}.`,
      yahoo: 'Not your normal password. In Yahoo, open Account security and generate an app password.',
      icloud: `Not your normal password. Make an app-specific password at ${link('https://account.apple.com', 'account.apple.com')}.`,
      other: 'Your email provider can tell you these servers. Outlook.com and Microsoft 365 mostly block this kind of sign-in.',
    };
    const show = () => { const v = $('#emService').value; $('#emHelp').innerHTML = help[v]; $('#emServers').hidden = v !== 'other'; };
    $('#emService').onchange = show; show();
  }

  $('#smsSeg').onclick = async (e) => {
    const p = e.target.closest('[data-p]')?.dataset.p; if (!p || p === s.sms.provider) return;
    // Twilio needs its login first, so show the form instead of switching.
    if (p === 'twilio' && !s.twilio) {
      $$('#smsSeg button').forEach((x) => x.classList.toggle('on', x.dataset.p === p));
      $('#smsBody').innerHTML = texting.twilio; wireForm($('#smsBody form')); return;
    }
    await post('sms-provider', { provider: p }).then(refresh, () => {});
  };

  if ($('#testMode')) $('#testMode').onchange = async () => {
    const on = $('#testMode').checked;
    let discard = false;
    if (!on) {
      const n = s.sms.queued;
      if (!(await confirmDialog('Send texts for real?', n ? `<b>${n}</b> text${n === 1 ? '' : 's'} written in test mode ${n === 1 ? 'is' : 'are'} still waiting. ${n === 1 ? 'It' : 'They'} will be thrown away, not sent. New texts will go out for real.` : 'From now on, texts you send go to real people.', { ok: 'Turn off test mode' }))) { $('#testMode').checked = true; return; }
      discard = true;
    }
    await post('test-mode', { on, discard }).then(refresh, () => {});
  };

  $$('#page [data-disconnect]').forEach((btn) => { btn.onclick = async () => {
    if (!(await confirmDialog('Disconnect this account?', 'The saved login is deleted from this computer. Your contacts and history stay.', { ok: 'Disconnect', danger: true }))) return;
    await post('disconnect', { what: btn.dataset.disconnect }).then(refresh, () => {});
  }; });
}

// ---------------------------------------------------------------- command palette
async function commandPalette() {
  modal.open(`<div class="cmdk"><div class="q">${icon('search')}<input id="kq" placeholder="Search contacts or type a command…" autofocus><kbd>Esc</kbd></div><div class="res" id="kres"></div></div>`, { wide: false });
  $('#modal').classList.add('cmdk');
  const cmds = [
    ...Object.entries(PAGES).map(([k, p]) => ({ label: `Go to ${p.title}`, ic: p.icon, run: () => { location.hash = k; } })),
    { label: 'New estimate', ic: 'file', run: () => newEstimate() }, { label: 'New job', ic: 'calendar', run: () => newJob() }, { label: 'Ask suppliers for prices', ic: 'truck', run: () => askSuppliers() }, { label: 'Add supplier', ic: 'truck', run: () => editSupplier() }, { label: 'New contact', ic: 'plus', run: newContact },
    { label: 'New campaign', ic: 'campaigns', run: newCampaign }, { label: 'Import contacts', ic: 'upload', run: importCsv },
  ];
  let items = []; let sel = 0;
  const draw = () => {
    $('#kres').innerHTML = items.map((it, i) => (it.grp ? `<div class="grp">${esc(it.grp)}</div>` : '') + `<div class="it ${i === sel ? 'on' : ''}" data-i="${i}">${it.html}</div>`).join('') || '<div class="empty small">No results</div>';
    $('#kres .it.on')?.scrollIntoView({ block: 'nearest' });
  };
  const run = async () => {
    const q = $('#kq').value.trim().toLowerCase();
    const cmd = cmds.filter((c) => !q || c.label.toLowerCase().includes(q)).slice(0, 6).map((c, i) => ({ grp: i === 0 ? 'Actions' : '', html: `${icon(c.ic)}${esc(c.label)}`, go: c.run }));
    let people = [];
    if (q) {
      const { contacts } = await api('/api/contacts?' + new URLSearchParams({ q, limit: 8, exclude_tag: 'call-only' }));
      people = contacts.map((c, i) => ({ grp: i === 0 ? 'Contacts' : '', html: `${avatar(displayName(c))}<span>${esc(displayName(c))}</span>${stagePill(c.stage)}<span class="sb">${esc(fmtPhone(c.phone) || c.email || '')}</span>`, go: () => openContact(c.id) }));
    }
    items = q ? [...people, ...cmd] : cmd; sel = 0; draw();
  };
  let t; $('#kq').oninput = () => { clearTimeout(t); t = setTimeout(run, 120); }; run();
  $('#kq').onkeydown = (e) => {
    if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); draw(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    if (e.key === 'Enter' && items[sel]) { const go = items[sel].go; modal.close(); go(); }
  };
  $('#kres').onclick = (e) => { const el = e.target.closest('[data-i]'); if (el) { const go = items[el.dataset.i].go; modal.close(); go(); } };
}
$('#searchBtn').onclick = commandPalette;
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); commandPalette(); }
  if (e.key === 'Escape') { if ($('#modalWrap').classList.contains('on')) modal.close(); else if (current) closeContact(); }
});

// ---------------------------------------------------------------- start
(async () => {
  await refreshStatus().catch(() => {});
  route();
  refreshCounts().catch(() => {});
  loadTags().catch(() => {});
  setInterval(() => {
    refreshStatus().catch(() => {});
    refreshCounts().catch(() => {});
    // Live pages refresh quietly; forms and the contact page are left alone while open.
    const busy = $('#modalWrap').classList.contains('on') || current || document.activeElement?.matches('input, textarea, select');
    if (!busy && ['home', 'inbox', 'pipeline', 'money', 'sent'].includes(pageName())) route();
  }, 30000);
})();
