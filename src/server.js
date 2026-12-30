// `npm start`: dashboard on http://localhost:<port> plus the sending worker.
import path from 'node:path';
import express from 'express';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { loadConfig, ROOT } from './config.js';
import * as crm from './crm.js';
import { startWorker, syncSoon } from './worker.js';
import * as setup from './setup.js';
import { recordText } from './sync.js';
import { planFollowUps, composeFollowUp, sendFollowUp, getSettings as getFollowUpSettings, saveSettings as saveFollowUpSettings } from './followups.js';
import { draftInvoiceFromEstimate, setDocIgnored, recordAlternatePayment, listProducts, findOrCreateCustomer, createEstimate,
  composeDocMessage, sendDocs, acceptEstimate } from './wave-actions.js';
import { syncWave } from './wave-sync.js';
import { installAuth, loadAuth, setPassword, checkPassword, startSession } from './auth.js';
import { askLine, reviewList, resolveReview } from './consent.js';
import * as jobs from './jobs.js';
import * as suppliers from './suppliers.js';

const app = express();
const cfg = loadConfig();
const isLocalHost = ['127.0.0.1', 'localhost', '::1'].includes(cfg.dashboardHost);
app.disable('x-powered-by');

// Browser hardening: only our own code runs, the page can't be framed, nothing
// leaks via referrers, and API responses are never cached.
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "
      + "img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    // same-origin: nothing leaks to other sites, but our own forms keep a real Origin
    // (with no-referrer, Firefox sends "Origin: null" and the CSRF check below blocks sign-in).
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
  });
  if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
  next();
});

// Cross-site request forgery: changes must come from a page on this same site.
app.use((req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  const origin = req.headers.origin ?? req.headers.referer;
  if (origin) {
    let host;
    try { host = new URL(origin).host; } catch { host = null; }
    if (host !== req.headers.host) return res.status(403).json({ error: 'Cross-site request blocked' });
  }
  next();
});
if (!loadAuth() && !isLocalHost) {
  console.error('Refusing to listen on the network without a password. Run `npm run set-password` first.');
  process.exit(1);
}
installAuth(app);
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(ROOT, 'public')));

const route = (method, url, fn) =>
  app[method](url, async (req, res) => {
    try { res.json(await fn(req)); } catch (e) { res.status(400).json({ error: e.message }); }
  });

route('get', '/api/status', () => ({ ...crm.status(), has_password: !!loadAuth() }));

// Settings
const connect = (fn) => async (r) => { const out = await fn(r.body); syncSoon(); return out; };
route('get', '/api/setup', () => setup.getSetup());
route('post', '/api/setup/business', (r) => setup.saveBusiness(r.body));
route('post', '/api/setup/wording', (r) => setup.saveWording(r.body));
route('post', '/api/setup/wave', connect(setup.connectWave));
route('post', '/api/setup/email', connect(setup.connectEmail));
route('post', '/api/setup/twilio', connect(setup.connectTwilio));
route('post', '/api/setup/sms-provider', connect((b) => setup.setSmsProvider(b.provider)));
route('post', '/api/setup/test-mode', connect(setup.setTestMode));
route('post', '/api/setup/disconnect', (r) => setup.disconnect(r.body.what));
app.post('/api/setup/password', (req, res) => {
  try {
    if (loadAuth() && !checkPassword(req.body.current)) throw new Error('The current password is wrong');
    setPassword(req.body.password);
    startSession(req, res);
    res.json(setup.getSetup());
  } catch (e) { res.status(400).json({ error: e.message }); }
});

route('get', '/api/contacts', (r) => crm.listContacts({
  tag: r.query.tag || undefined, exclude_tag: r.query.exclude_tag || undefined, stage: r.query.stage || undefined,
  query: r.query.q || undefined,
  limit: Number(r.query.limit ?? 100), offset: Number(r.query.offset ?? 0),
}));
route('get', '/api/contacts/:id', (r) => {
  const contact = crm.getContact(Number(r.params.id));
  if (!contact) throw new Error('Contact not found');
  return { contact, history: crm.contactHistory(contact.id), docs: crm.contactDocs(contact.id), consent: crm.consentHistory(contact.id),
    notes: jobs.listNotes(contact.id), jobs: jobs.listJobs({ contact_id: contact.id, status: 'all' }), supplier: suppliers.getSupplier(contact.id) };
});
route('get', '/api/inbox', (r) => crm.recentActivity({
  kinds: r.query.kinds ? String(r.query.kinds).split(',') : undefined,
  limit: Number(r.query.limit ?? 100),
}));
route('get', '/api/money', () => crm.waveOverview());
route('get', '/api/pipeline', () => crm.pipeline());
route('get', '/api/followups', () => planFollowUps());
route('get', '/api/followups/settings', () => getFollowUpSettings());
route('post', '/api/followups/settings', (r) => saveFollowUpSettings(r.body));
route('post', '/api/followups/compose', (r) => composeFollowUp(r.body.doc_id, r.body.channel));
route('post', '/api/followups/send', (r) => sendFollowUp({ docId: r.body.doc_id, channel: r.body.channel, subject: r.body.subject, body: r.body.body }));
route('post', '/api/wave/draft-invoice', async (r) => {
  const out = await draftInvoiceFromEstimate(r.body.estimate);
  await syncWave();
  return out;
});
route('get', '/api/wave/products', () => listProducts());

// New estimate(s) for a CRM contact: one Wave draft per option.
route('post', '/api/wave/estimates', async (r) => {
  const contact = crm.getContact(Number(r.body.contact_id));
  if (!contact) throw new Error('Pick a contact first');
  const name = `${contact.first_name} ${contact.last_name}`.trim() || contact.company;
  if (!name) throw new Error('This contact needs a name before an estimate can be made');
  const options = (r.body.options ?? []).filter((o) => o.items?.length);
  if (!options.length) throw new Error('Add at least one line item');
  const cust = await findOrCreateCustomer({
    name, firstName: contact.first_name || undefined, lastName: contact.last_name || undefined,
    phone: contact.phone ?? undefined, email: contact.email ?? undefined,
    address: contact.address ? { line1: contact.address } : undefined,
  });
  const made = [];
  for (const o of options) {
    made.push(await createEstimate({ customerId: cust.id, subhead: o.subhead ?? '',
      items: o.items.map((i) => ({ product: i.product, description: i.description, price: Number(i.price), quantity: Number(i.quantity || 1) })) }));
  }
  await syncWave();
  // Make sure the Wave customer is tied to this contact even if phone/email didn't match.
  crm.linkWaveCustomer?.(contact.id, cust.id);
  return { customer: cust, estimates: made };
});

route('post', '/api/wave/compose', (r) => {
  const contact = crm.getContact(Number(r.body.contact_id));
  const docs = (r.body.doc_ids ?? []).map((id) => crm.waveDoc(id)).filter(Boolean);
  if (!contact || !docs.length) throw new Error('Pick at least one estimate or invoice');
  return composeDocMessage(contact, docs, r.body.channel);
});

route('post', '/api/wave/send', async (r) => {
  const out = await sendDocs({ contactId: Number(r.body.contact_id), docIds: r.body.doc_ids, channel: r.body.channel, subject: r.body.subject, body: r.body.body });
  await syncWave();
  return out;
});

route('post', '/api/wave/estimates/:id/accept', async (r) => {
  const out = await acceptEstimate(r.params.id);
  await syncWave();
  return out;
});

route('post', '/api/wave/alternate-payment', async (r) => {
  const out = await recordAlternatePayment(r.body.invoice, { amount: r.body.amount, date: r.body.date, kind: r.body.kind });
  await syncWave();
  return out;
});
route('post', '/api/wave/ignore', (r) => {
  const out = setDocIgnored(r.body.id, r.body.ignored ?? true);
  return out;
});
// Notes and jobs
route('post', '/api/notes', (r) => jobs.addNote(r.body));
route('post', '/api/notes/:id', (r) => jobs.updateNote(Number(r.params.id), r.body));
route('delete', '/api/notes/:id', (r) => jobs.deleteNote(Number(r.params.id)));
route('get', '/api/schedule', () => jobs.schedule());
route('get', '/api/jobs', (r) => jobs.listJobs({ status: r.query.status || 'all', contact_id: r.query.contact_id ? Number(r.query.contact_id) : undefined }));
route('get', '/api/jobs/from-estimate/:id', (r) => jobs.jobDraftFromEstimate(r.params.id));
route('get', '/api/jobs/:id', (r) => { const j = jobs.getJob(Number(r.params.id)); if (!j) throw new Error('Job not found'); return j; });
route('post', '/api/jobs', (r) => jobs.saveJob(r.body));
route('delete', '/api/jobs/:id', (r) => jobs.deleteJob(Number(r.params.id)));
route('get', '/api/suppliers', (r) => suppliers.listSuppliers({ query: r.query.q || undefined, material: r.query.material || undefined }));
route('get', '/api/suppliers/materials', () => suppliers.materials());
route('post', '/api/suppliers', (r) => suppliers.saveSupplier(r.body));
route('post', '/api/suppliers/message', (r) => suppliers.messageSuppliers(r.body));
route('delete', '/api/suppliers/:id', (r) => suppliers.removeSupplier(Number(r.params.id)));
route('get', '/api/needs-reply', (r) => crm.needsReply({ days: Number(r.query.days ?? 30) }));
route('post', '/api/consent', (r) => crm.setConsent(r.body));
route('get', '/api/consent/ask-line', () => ({ line: askLine() }));
route('get', '/api/consent/review', () => reviewList());
route('post', '/api/consent/review', (r) => resolveReview(r.body.id, r.body.action));
route('get', '/api/tags', () => crm.allTags());
route('post', '/api/contacts', (r) => crm.upsertContact(r.body));
route('delete', '/api/contacts/:id', (r) => ({ deleted: crm.deleteContact(Number(r.params.id)) }));
route('post', '/api/contacts/import', (r) => crm.importCsv(r.body.csv, r.body));
route('post', '/api/opt-out', (r) => crm.setOptOut(r.body.address, r.body.channel, r.body.opted_out ?? true, { source: r.body.opted_out === false ? 'opt-out undone in the dashboard (they asked to get messages again)' : 'opted out in the dashboard' }));
route('get', '/api/campaigns', () => crm.listCampaigns());
route('post', '/api/campaigns', (r) => crm.createCampaign(r.body));
route('get', '/api/campaigns/:id/preview', (r) => crm.previewCampaign(Number(r.params.id)));
route('post', '/api/campaigns/:id/launch', (r) => crm.launchCampaign(Number(r.params.id)));
route('post', '/api/campaigns/:id/:action', (r) => crm.controlCampaign(Number(r.params.id), r.params.action));
route('post', '/api/messages', (r) => crm.queueOne(r.body));
// Texting by hand
route('get', '/api/texts-to-send', () => crm.textsToSend());
route('post', '/api/texts-to-send/:id', (r) => crm.resolveManualText(Number(r.params.id), r.body.sent === true));
route('post', '/api/contacts/:id/reply', (r) => {
  const contact = crm.getContact(Number(r.params.id));
  const body = String(r.body.body ?? '').trim();
  if (!contact?.phone) throw new Error('This contact has no phone number');
  if (!body) throw new Error('Type what they said');
  return recordText({ id: randomUUID(), phone: contact.phone, direction: 'in', body, at: new Date().toISOString(), source: 'manual' });
});
route('get', '/api/messages', (r) => crm.listMessages({
  campaign_id: r.query.campaign_id ? Number(r.query.campaign_id) : undefined,
  status: r.query.status || undefined, channel: r.query.channel || undefined,
  limit: Number(r.query.limit ?? 100),
}));

const port = cfg.dashboardPort;
let stopWorker = async () => {};
// The worker only starts once we own the port, so a second copy can never run
// alongside the first (it would sync and send twice).
const httpServer = app.listen(port, cfg.dashboardHost, (err) => {
  // Express 5 calls this even when listening failed, with the error.
  if (err) return startupFailed(err);
  console.log(`Dashboard: http://localhost:${port}${loadAuth() ? ' (password protected)' : ''}`);
  // CRM_NO_WORKER=1: dashboard only, nothing is sent or synced (used by the demo).
  if (!process.env.CRM_NO_WORKER) stopWorker = startWorker();
  if (process.env.CRM_OPEN_BROWSER) openBrowser(`http://localhost:${port}`);
});
httpServer.on('error', startupFailed);

function openBrowser(url) {
  const [cmd, args] = { win32: ['cmd', ['/c', 'start', '', url]], darwin: ['open', [url]] }[process.platform] ?? ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

function startupFailed(e) {
  if (e.code === 'EADDRINUSE') {
    console.error(`\nThe CRM is already running (port ${port} is in use). Use the window that's already open,`
      + `\nor close every CRM window and start it once. This copy is exiting without doing anything.`);
  } else {
    console.error(`Could not start the dashboard: ${e.message}`);
  }
  process.exit(1);
}

const shutdown = async () => {
  console.log('shutting down...');
  httpServer.close();
  await stopWorker();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
