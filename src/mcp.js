// MCP server (stdio) exposing the CRM to Claude. It only reads/writes the
// database; the worker started by `npm start` does the actual sending.
import fs from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import * as crm from './crm.js';
import * as jobs from './jobs.js';
import * as suppliers from './suppliers.js';
import { draftInvoiceFromEstimate, setDocIgnored, findEstimate, ignoreCustomer, recordAlternatePayment, markEstimateSettled, findOrCreateCustomer, createEstimate } from './wave-actions.js';
import { db } from './db.js';
import { syncWave } from './wave-sync.js';
import { planFollowUps } from './followups.js';

const server = new McpServer({ name: 'hometown-crm', version: '1.0.0' });

const ok = (data) => ({ content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] });
const fail = (e) => ({ content: [{ type: 'text', text: `Error: ${e.message}` }], isError: true });
function tool(name, description, inputSchema, handler, annotations = {}) {
  server.registerTool(name, { description, inputSchema, annotations }, async (args) => {
    try { return ok(await handler(args)); } catch (e) { return fail(e); }
  });
}

const channel = z.enum(['sms', 'email']);
const tags = z.array(z.string());

tool('crm_status',
  'Worker health (texting, email and Wave connections, test mode), sent-today counts vs daily caps, quiet hours, queue counts.',
  {}, () => crm.status(), { readOnlyHint: true });

tool('contacts_search', 'Search contacts by tag and/or free text (name, phone, email, notes).',
  { tag: z.string().optional(), exclude_tag: z.string().optional().describe('e.g. "call-only" to hide unknown callers'),
    stage: z.enum(['quoted', 'booked', 'invoiced', 'paid', 'expired']).optional().describe('Pipeline stage from Wave'),
    query: z.string().optional(), limit: z.number().int().max(500).optional(), offset: z.number().int().optional() },
  (a) => crm.listContacts(a), { readOnlyHint: true });

tool('contact_history',
  'Full history with one contact: texts, calls (with summaries; set include_transcripts for full call transcripts), voicemails, email replies, and messages the CRM sent. Newest first.',
  { contact_id: z.number().int(), limit: z.number().int().max(500).optional(), include_transcripts: z.boolean().optional() },
  ({ contact_id, limit, include_transcripts }) => {
    const contact = crm.getContact(contact_id);
    if (!contact) throw new Error(`No contact ${contact_id}`);
    const history = crm.contactHistory(contact_id, { limit }).map((h) => ({
      ...h, detail: include_transcripts || h.kind === 'email' ? h.detail : h.detail ? `[${h.detail.length} chars; set include_transcripts]` : '',
    }));
    return { contact, history };
  }, { readOnlyHint: true });

tool('inbox_recent',
  'Recent incoming texts, calls, voicemails and email replies across all contacts (synced every few minutes). Use to see who reached out and what needs a reply.',
  { kinds: z.array(z.enum(['sms', 'mms', 'call', 'voicemail', 'email'])).optional(),
    since: z.string().optional().describe('ISO date/time, e.g. 2026-10-21'), limit: z.number().int().max(500).optional() },
  (a) => crm.recentActivity(a).map(({ detail, ...r }) => ({ ...r, has_transcript: !!detail })), { readOnlyHint: true });

tool('needs_reply',
  'Who is waiting on us: contacts whose texts, voicemails or emails since our last reply still need an answer (thank-yous and reactions are ignored). Use to plan follow-ups.',
  { days: z.number().int().max(365).optional().describe('Look-back window, default 14') },
  ({ days }) => crm.needsReply({ days }).map(({ detail, ...r }) => r), { readOnlyHint: true });

tool('wave_money',
  'Money picture from Wave (synced every 15 min): unpaid invoices (who owes what, days since sent/overdue), quotes waiting on the customer, accepted estimates not yet invoiced (work to do or bill), drafts, and totals. Read-only.',
  {}, () => crm.waveOverview(), { readOnlyHint: true });

tool('wave_draft_invoice',
  'Create a DRAFT invoice in Wave from an accepted estimate (copies line items and discounts). Not sent to the customer; refuses duplicates. Requires confirm=true after the user approves.',
  { estimate: z.string().describe('Estimate number, e.g. "19052"'), confirm: z.literal(true) },
  async ({ estimate }) => {
    const out = await draftInvoiceFromEstimate(estimate);
    await syncWave();
    return out;
  });

tool('wave_ignore_doc', 'Mark a Wave estimate/invoice as not real (e.g. a test quote) so it is left out of totals, stages and follow-ups. ignored=false undoes it.',
  { estimate_or_id: z.string(), ignored: z.boolean().default(true) },
  async ({ estimate_or_id, ignored }) => {
    const out = setDocIgnored(findEstimate(estimate_or_id).id, ignored);
    await syncWave();
    return out;
  });

tool('wave_create_estimate',
  'Create a DRAFT estimate in Wave (never sent to the customer). Finds the Wave customer by phone/email/name or creates them. Uses product names that already exist in Wave, and the terms from Settings. For alternative options (e.g. repair vs replace) create separate estimates. Read the customer history first so descriptions match what was discussed. Requires confirm=true after the user approves.',
  {
    customer: z.object({
      name: z.string(), firstName: z.string().optional(), lastName: z.string().optional(),
      phone: z.string().optional(), email: z.string().optional(),
      address: z.object({ line1: z.string(), city: z.string().optional(), state: z.string().optional().describe('Two letters; defaults to the one in Settings'), zip: z.string().optional() }).optional(),
    }),
    items: z.array(z.object({ product: z.string(), description: z.string().optional(), price: z.number(), quantity: z.number().optional() })).min(1),
    subhead: z.string().optional().describe('e.g. "Option 1: Repair"'),
    confirm: z.literal(true),
  },
  async ({ customer, items, subhead }) => {
    const cust = await findOrCreateCustomer(customer);
    const estimate = await createEstimate({ customerId: cust.id, items, subhead });
    await syncWave();
    return { customer: cust, estimate };
  });

tool('wave_record_alternate_payment',
  'Record a payment received outside the Wave checkout on a Wave invoice, deposited to the business checking account. kind: alternate (Venmo/Zelle etc., recorded as "Alternate payment"), ach, cash, or check. A draft invoice is finalized first WITHOUT being sent. No receipt is emailed. Requires confirm=true after the user approves.',
  { invoice: z.string().describe('Invoice number, e.g. "70"'), amount: z.number().positive().optional().describe('Defaults to the full amount due'),
    date: z.string().optional().describe('YYYY-MM-DD, defaults to today'),
    kind: z.enum(['alternate', 'ach', 'cash', 'check']).default('alternate'), confirm: z.literal(true) },
  async ({ invoice, amount, date, kind }) => {
    const out = await recordAlternatePayment(invoice, { amount, date, kind });
    await syncWave();
    return out;
  });

tool('wave_mark_estimate_paid',
  'Mark accepted estimates as settled/paid IN THE CRM ONLY (e.g. paid via other invoices or before Wave). Removes them from "accepted, not invoiced" and counts the customer as paid. Nothing is recorded in Wave. paid=false undoes it.',
  { estimates: z.array(z.string()).describe('Estimate numbers, e.g. ["1893"]'), paid: z.boolean().default(true) },
  async ({ estimates, paid }) => {
    const out = estimates.map((n) => markEstimateSettled(n, paid));
    await syncWave();
    return out;
  });

tool('wave_ignore_customer',
  'Treat a Wave customer as fake (e.g. a test customer): stop syncing them, drop their estimates/invoices from the CRM, and delete the contact the Wave sync created for them (real contacts are only unlinked). Nothing changes in Wave itself.',
  { customer_name: z.string().describe('Exact customer name as shown in Wave') },
  async ({ customer_name }) => {
    const ids = db.prepare('SELECT DISTINCT wave_customer_id FROM wave_docs WHERE customer_name = ?').all(customer_name);
    if (ids.length !== 1) throw new Error(`Found ${ids.length} Wave customers named "${customer_name}"; need exactly one`);
    const out = ignoreCustomer(ids[0].wave_customer_id);
    await syncWave();
    return out;
  });

tool('quote_followups', 'Preview follow-ups on open quotes and unpaid invoices: which are due next (with the exact message), whether auto-sending is on for each, and why others are skipped. When on, the worker sends due ones hourly, 9am-5pm.',
  {}, () => planFollowUps(), { readOnlyHint: true });

tool('contact_wave_docs', "One contact's Wave estimates and invoices (status, totals, amount due, view links).",
  { contact_id: z.number().int() }, ({ contact_id }) => crm.contactDocs(contact_id), { readOnlyHint: true });

tool('tags_list', 'List all tags with contact counts.', {}, () => crm.allTags(), { readOnlyHint: true });

tool('contact_upsert',
  'Create or update a contact (matched by id, then phone, then email). `tags` replaces all tags; `add_tags` appends. Only set sms_consent=true if the person actually gave written permission for marketing texts, and pass consent_source saying how (e.g. "website form, offers box ticked").',
  {
    id: z.number().int().optional(),
    first_name: z.string().optional(), last_name: z.string().optional(),
    phone: z.string().optional(), email: z.string().optional(),
    company: z.string().optional(), address: z.string().optional(),
    tags: tags.optional(), add_tags: tags.optional(), notes: z.string().optional(),
    sms_consent: z.boolean().optional(), email_consent: z.boolean().optional(),
    consent_source: z.string().optional().describe('Required when granting consent: how/where they agreed. Saved as proof.'),
  },
  (a) => crm.upsertContact(a));

tool('contact_delete', 'Permanently delete a contact.', { id: z.number().int() },
  ({ id }) => ({ deleted: crm.deleteContact(id) }), { destructiveHint: true });

tool('contacts_import_csv',
  'Import contacts from a CSV file path or CSV text. Recognized headers: first_name, last_name, name, phone, email, company, address, tags (separated by ;), notes, sms_consent, email_consent.',
  {
    file_path: z.string().optional(), csv: z.string().optional(), tags: tags.optional(),
    sms_consent: z.boolean().optional().describe('Apply to rows without an sms_consent column'),
    email_consent: z.boolean().optional(),
    consent_source: z.string().optional().describe('How these people agreed (saved as proof)'),
  },
  ({ file_path, csv, ...opts }) => {
    const text = csv ?? (file_path ? fs.readFileSync(file_path, 'utf8') : null);
    if (!text) throw new Error('Provide file_path or csv');
    return crm.importCsv(text, opts);
  });

tool('contacts_tag', 'Add and/or remove tags on several contacts.',
  { contact_ids: z.array(z.number().int()), add: tags.optional(), remove: tags.optional() },
  ({ contact_ids, ...t }) => crm.tagContacts(contact_ids, t));

tool('contacts_set_consent',
  'Mark contacts (by tag or ids) as having given (or withdrawn) permission for marketing texts/emails. Only use when the user confirms these people actually agreed in writing; source (how they agreed) is required and saved as proof. Opted-out contacts are never changed.',
  { tag: z.string().optional(), contact_ids: z.array(z.number().int()).optional(), channel, consent: z.boolean(), source: z.string().optional().describe('How they agreed, e.g. "website form, offers box ticked". Required when consent=true.') },
  (a) => crm.setConsent(a));

tool('contact_opt_out',
  'Record that a phone/email opted out (e.g. they replied STOP) or opted back in. Opting out cancels anything still queued to them.',
  { address: z.string().describe('Phone number or email'), channel: channel.optional(), opted_out: z.boolean().default(true) },
  ({ address, channel: ch, opted_out }) => crm.setOptOut(address, ch, opted_out, { source: opted_out ? 'opted out via Claude' : 'opt-out undone via Claude' }));

tool('notes_list', "A contact's notes (call notes, what they want, measurements...), pinned first then newest.",
  { contact_id: z.number().int() }, ({ contact_id }) => jobs.listNotes(contact_id), { readOnlyHint: true });

tool('note_add', 'Add a note to a contact (optionally on one of their jobs). Use for what a caller wants, when, measurements, anything worth remembering.',
  { contact_id: z.number().int(), body: z.string(), job_id: z.number().int().optional(), author: z.string().optional().describe('Who is writing, e.g. "Sam"') },
  (a) => jobs.addNote({ ...a, author: a.author ?? 'Claude' }));

tool('jobs_schedule', 'The job schedule: open jobs grouped as overdue, this week, next week, later and not scheduled yet, plus recently finished. Each job has scope, measurements, materials, address, price.',
  {}, () => jobs.schedule(), { readOnlyHint: true });

tool('job_get', 'One job with its scope of work, measurements, materials, linked estimate and job notes.',
  { id: z.number().int() }, ({ id }) => jobs.getJob(id), { readOnlyHint: true });

tool('job_save', 'Create or update a job (pass id to update). date is YYYY-MM-DD in the business timezone, or "" for not scheduled yet. Only fields you pass are changed. To start from an accepted Wave estimate pass estimate_id (the scope, price and title are filled in from it).',
  {
    id: z.number().int().optional(), contact_id: z.number().int().optional(), title: z.string().optional(),
    date: z.string().optional(), time: z.string().optional(), days: z.number().int().optional(), address: z.string().optional(),
    scope: z.string().optional(), measurements: z.string().optional(), materials: z.string().optional(),
    price: z.number().optional(), estimate_id: z.string().optional(), status: z.enum(['open', 'done', 'cancelled']).optional(),
  },
  (a) => jobs.saveJob(!a.id && a.estimate_id ? { ...jobs.jobDraftFromEstimate(a.estimate_id), ...a } : a));

tool('suppliers_list', 'List suppliers with what they carry, phone/email, whether they deliver, account number and their latest message. Filter by free text and/or a material.',
  { query: z.string().optional(), material: z.string().optional() },
  (a) => suppliers.listSuppliers(a), { readOnlyHint: true });

tool('supplier_save', 'Add or edit a supplier (pass id to edit). carries is a list of materials, e.g. ["Lumber","Paint"]. prefers = how they like to be contacted. An existing contact with the same phone/email becomes the supplier.',
  {
    id: z.number().int().optional(), company: z.string().optional(), first_name: z.string().optional(), last_name: z.string().optional(),
    phone: z.string().optional(), email: z.string().optional(), address: z.string().optional(), notes: z.string().optional(),
    carries: z.array(z.string()).optional(), account_no: z.string().optional(), hours: z.string().optional(), website: z.string().optional(),
    delivers: z.boolean().optional(), prefers: z.enum(['sms', 'email', 'call']).optional(),
  },
  (a) => suppliers.saveSupplier(a.id ? { ...suppliers.getSupplier(a.id), ...a } : a));

tool('suppliers_message',
  "Text/email the same request (e.g. price and availability on 10 sheets of plywood) to one or more suppliers. channel 'auto' uses each one's preference. {{first_name|there}} becomes each supplier's name. Pass job_id to log the request on that job. Requires confirm=true: show the user the exact message and recipients and get their go-ahead first.",
  { ids: z.array(z.number().int()).min(1), channel: z.enum(['auto', 'sms', 'email']).optional(), subject: z.string().optional(), body: z.string(),
    job_id: z.number().int().optional(), confirm: z.literal(true) },
  ({ confirm, ...a }) => suppliers.messageSuppliers({ ...a, author: 'Claude' }));

tool('consent_history', "A contact's permanent consent record: every permission granted or withdrawn and every opt-out, with how and the evidence.",
  { contact_id: z.number().int() }, ({ contact_id }) => crm.consentHistory(contact_id), { readOnlyHint: true });

tool('campaign_create',
  'Create a draft SMS or email blast. Body supports {{first_name}}, {{last_name}}, {{name}}, with fallbacks like {{first_name|there}}. Empty tags = all contacts. SMS gets an opt-out footer automatically.',
  {
    name: z.string(), channel, body: z.string(), subject: z.string().optional(),
    tags: tags.optional(), tag_match: z.enum(['any', 'all']).optional(),
    purpose: z.enum(['marketing', 'service']).optional().describe('service = only about work these customers booked (visits, scheduling); skips marketing consent but still honors opt-outs. Needs contact_ids.'),
    contact_ids: z.array(z.number().int()).optional().describe('Hand-picked recipients instead of tags'),
  },
  (a) => crm.createCampaign(a));

tool('campaign_update', 'Edit a draft campaign.',
  { id: z.number().int(), name: z.string().optional(), body: z.string().optional(), subject: z.string().optional(),
    tags: tags.optional(), tag_match: z.enum(['any', 'all']).optional() },
  ({ id, ...patch }) => crm.updateCampaign(id, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))));

tool('campaign_preview', 'Show how many contacts a campaign will reach, who is skipped and why, and sample rendered messages. Always run before launching.',
  { id: z.number().int() }, ({ id }) => crm.previewCampaign(id), { readOnlyHint: true });

tool('campaign_launch',
  'Queue a draft campaign for sending. Requires confirm=true. Show the user the preview and get their explicit go-ahead first.',
  { id: z.number().int(), confirm: z.literal(true) },
  ({ id }) => crm.launchCampaign(id));

tool('campaign_control', 'Pause, resume or cancel a campaign.',
  { id: z.number().int(), action: z.enum(['pause', 'resume', 'cancel']) },
  ({ id, action }) => crm.controlCampaign(id, action));

tool('campaigns_list', 'List campaigns with per-status message counts.', {}, () => crm.listCampaigns(), { readOnlyHint: true });

tool('message_send_one',
  'Queue a single text or email to a contact (by contact_id) or a raw phone/email address. Opt-outs and consent are respected.',
  { channel, contact_id: z.number().int().optional(), to: z.string().optional(), subject: z.string().optional(), body: z.string() },
  (a) => crm.queueOne(a));

tool('messages_list', 'List recent messages, filterable by campaign, status and channel.',
  { campaign_id: z.number().int().optional(), status: z.enum(['queued', 'sending', 'sent', 'failed', 'skipped', 'cancelled']).optional(),
    channel: channel.optional(), limit: z.number().int().max(500).optional() },
  (a) => crm.listMessages(a), { readOnlyHint: true });

await server.connect(new StdioServerTransport());
