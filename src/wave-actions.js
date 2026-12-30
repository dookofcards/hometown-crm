// The few things the CRM writes to Wave. Drafts only: nothing here sends an
// invoice to a customer, and a draft can be deleted in Wave.
import { db, kvGet, kvSet } from './db.js';
import { gql } from './providers/wave.js';
import { loadConfig, requireWave } from './config.js';
import { business, intro, signature, requireBusinessName, estimateTerms } from './business.js';
import { shouldAsk, askLine } from './consent.js';

/** Wave documents the user marked as not real (e.g. test quotes). */
export const ignoredDocs = () => kvGet('wave.ignoreDocs', []);

export function setDocIgnored(docId, ignored = true) {
  const set = new Set(ignoredDocs());
  ignored ? set.add(docId) : set.delete(docId);
  kvSet('wave.ignoreDocs', [...set]);
  return { id: docId, ignored };
}

/** The account manual payments are deposited to (the one used for past manual payments). */
async function depositAccountId() {
  const { businessId } = requireWave();
  const d = await gql(`query($id: ID!) { business(id: $id) { invoices(page: 1, pageSize: 100, status: PAID) { edges { node {
      payments { origin account { id name } } } } } } }`, { id: businessId });
  const manual = d.business.invoices.edges.flatMap((e) => e.node.payments ?? []).filter((p) => p.origin === 'BUSINESS' && p.account && !/wave payments/i.test(p.account.name));
  if (manual[0]) return manual[0].account;
  const accts = await gql(`query($id: ID!) { business(id: $id) { accounts(page: 1, pageSize: 50, subtypes: [CASH_AND_BANK]) { edges { node { id name } } } } }`, { id: businessId });
  const bank = accts.business.accounts.edges.map((e) => e.node).find((a) => /checking/i.test(a.name)) ?? accts.business.accounts.edges[0]?.node;
  if (!bank) throw new Error('No bank account found in Wave to deposit the payment to');
  return bank;
}

/** How a payment made outside Wave's own checkout is recorded. */
export const PAYMENT_KINDS = {
  alternate: { method: 'OTHER', memo: 'Alternate payment' }, // Venmo, Zelle, etc.
  ach: { method: 'BANK_TRANSFER', memo: 'ACH payment' },
  cash: { method: 'CASH', memo: 'Cash payment' },
  check: { method: 'CHEQUE', memo: 'Check payment' },
};

/**
 * Records a payment received outside Wave (Venmo, ACH, cash...). Finalizes a
 * draft invoice first WITHOUT sending it. Does not email a receipt.
 */
export async function recordAlternatePayment(invoiceNumber, { amount, date, kind = 'alternate' } = {}) {
  const { method, memo } = PAYMENT_KINDS[kind] ?? PAYMENT_KINDS.alternate;
  const { businessId } = requireWave();
  const local = db.prepare(`SELECT * FROM wave_docs WHERE kind = 'invoice' AND number = ?`).get(String(invoiceNumber));
  if (!local) throw new Error(`No Wave invoice #${invoiceNumber} (sync may be behind)`);
  if (local.status === 'PAID') throw new Error(`Invoice #${invoiceNumber} is already paid`);
  const pay = Number(amount ?? local.amount_due ?? local.total);
  if (!(pay > 0)) throw new Error('Payment amount must be more than $0');
  if (local.status !== 'DRAFT' && pay > local.amount_due + 0.005) throw new Error(`$${pay} is more than the $${local.amount_due} due`);

  if (local.status === 'DRAFT') {
    const a = await gql(`mutation($input: InvoiceApproveInput!) { invoiceApprove(input: $input) { didSucceed inputErrors { path message } } }`,
      { input: { invoiceId: local.id } });
    if (!a.invoiceApprove.didSucceed) throw new Error(`Could not finalize invoice: ${a.invoiceApprove.inputErrors.map((e) => e.message).join('; ')}`);
  }
  const account = await depositAccountId();
  const paymentDate = date ?? new Date().toLocaleDateString('en-CA', { timeZone: loadConfig().timezone });
  const r = await gql(`mutation($input: InvoicePaymentCreateManualInput!) { invoicePaymentCreateManual(input: $input) {
      didSucceed inputErrors { path message } invoicePayment { id amount paymentDate paymentMethod memo } } }`,
  { input: { invoiceId: local.id, paymentAccountId: account.id, amount: pay.toFixed(2), paymentDate, paymentMethod: method, exchangeRate: '1', memo } });
  const out = r.invoicePaymentCreateManual;
  if (!out.didSucceed) throw new Error(`Wave refused the payment: ${out.inputErrors.map((e) => `${e.path?.join('.')}: ${e.message}`).join('; ')}`);
  return { invoice: local.number, customer: local.customer_name, depositedTo: account.name, payment: out.invoicePayment };
}

/**
 * Accepted estimates the user confirmed are settled (paid some other way or
 * billed on other invoices). CRM-only: nothing is recorded in Wave.
 */
export const settledEstimates = () => kvGet('wave.settledEstimates', []);

export function markEstimateSettled(ref, settled = true) {
  const d = findEstimate(ref);
  const set = new Set(settledEstimates());
  settled ? set.add(d.id) : set.delete(d.id);
  kvSet('wave.settledEstimates', [...set]);
  return { estimate: d.number, customer: d.customer_name, total: d.total, settled };
}

/**
 * Finds a Wave customer by phone, email or exact name, or creates one.
 * address: { line1, city, state (two letters; defaults to the one in Settings), zip }
 */
export async function findOrCreateCustomer({ name, firstName, lastName, phone, email, address }) {
  const { businessId } = requireWave();
  const { country, region } = business();
  const state = address?.state || region;
  const d = await gql(`query($id: ID!) { business(id: $id) { customers(page: 1, pageSize: 500) { edges { node {
      id name email phone mobile } } } } }`, { id: businessId });
  const digits = (s) => String(s ?? '').replace(/\D/g, '').slice(-10);
  const match = d.business.customers.edges.map((e) => e.node).find((c) =>
    (phone && [c.phone, c.mobile].some((p) => p && digits(p) === digits(phone)))
    || (email && c.email?.toLowerCase() === email.toLowerCase())
    || c.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (match) return { id: match.id, name: match.name, created: false };
  const r = await gql(`mutation($input: CustomerCreateInput!) { customerCreate(input: $input) {
      didSucceed inputErrors { path message } customer { id name } } }`, { input: {
    businessId, name, firstName, lastName, phone, email,
    address: address ? { addressLine1: address.line1, city: address.city, provinceCode: state ? `${country}-${state.toUpperCase()}` : undefined, postalCode: address.zip, countryCode: country } : undefined,
  } });
  if (!r.customerCreate.didSucceed) throw new Error(`Wave refused the customer: ${r.customerCreate.inputErrors.map((e) => e.message).join('; ')}`);
  return { ...r.customerCreate.customer, created: true };
}

/**
 * Creates a DRAFT estimate in Wave (never sent). items: [{ product: 'Gutter cleaning', description, price, quantity }].
 * Uses the standard terms and validity from config unless memo/validDays are given.
 */
export async function createEstimate({ customerId, items, title = 'Estimate', subhead = '', memo, validDays }) {
  const { businessId } = requireWave();
  const cfg = loadConfig().estimates;
  const p = await gql(`query($id: ID!) { business(id: $id) { products(page: 1, pageSize: 500) { edges { node { id name isArchived isSold } } } } }`, { id: businessId });
  const products = p.business.products.edges.map((e) => e.node).filter((x) => !x.isArchived && x.isSold);
  const lines = items.map((i) => {
    const prod = products.find((x) => x.name.toLowerCase() === i.product.toLowerCase());
    if (!prod) throw new Error(`No Wave product named "${i.product}"`);
    return { productId: prod.id, description: i.description ?? '', quantity: String(i.quantity ?? 1), unitPrice: String(i.price) };
  });
  const today = new Date().toLocaleDateString('en-CA', { timeZone: loadConfig().timezone });
  const due = new Date(Date.now() + (validDays ?? cfg.validDays) * 86400000).toLocaleDateString('en-CA', { timeZone: loadConfig().timezone });
  const r = await gql(`mutation($input: EstimateCreateInput!) { estimateCreate(input: $input) {
      didSucceed inputErrors { path message } estimate { id estimateNumber status viewUrl total { value } } } }`, { input: {
    businessId, customerId, status: 'DRAFT', title, subhead, estimateDate: today, dueDate: due, items: lines, memo: memo ?? estimateTerms(validDays ?? cfg.validDays),
  } });
  if (!r.estimateCreate.didSucceed) throw new Error(`Wave refused the estimate: ${r.estimateCreate.inputErrors.map((e) => `${e.path?.join('.')}: ${e.message}`).join('; ')}`);
  return r.estimateCreate.estimate;
}

/** Products available for estimates (sold, not archived), for the dashboard form. */
export async function listProducts() {
  const { businessId } = requireWave();
  const p = await gql(`query($id: ID!) { business(id: $id) { products(page: 1, pageSize: 500) { edges { node {
      id name description unitPrice isArchived isSold } } } } }`, { id: businessId });
  const seen = new Set();
  return p.business.products.edges.map((e) => e.node)
    .filter((x) => !x.isArchived && x.isSold && !seen.has(x.name) && seen.add(x.name))
    .map((x) => ({ name: x.name, description: x.description ?? '', price: Number(x.unitPrice ?? 0) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const mutate = async (name, input) => {
  const type = name[0].toUpperCase() + name.slice(1);
  const r = (await gql(`mutation($input: ${type}Input!) { ${name}(input: $input) { didSucceed inputErrors { message } } }`, { input }))[name];
  if (!r.didSucceed) throw new Error(`${name}: ${r.inputErrors?.map((e) => e.message).join('; ')}`);
};

/**
 * Makes an estimate/invoice viewable by the customer through its link: finalizes a
 * draft and marks it sent as a shared link. Wave itself emails nobody.
 */
export async function shareDoc(docId) {
  const d = db.prepare('SELECT * FROM wave_docs WHERE id = ?').get(docId);
  if (!d) throw new Error('Unknown Wave document (sync may be behind)');
  const isEst = d.kind === 'estimate';
  if (d.status === 'DRAFT') await mutate(isEst ? 'estimateApprove' : 'invoiceApprove', isEst ? { estimateId: d.id } : { invoiceId: d.id });
  if (['DRAFT', 'SAVED', 'APPROVED'].includes(d.status)) {
    await mutate(isEst ? 'estimateMarkSent' : 'invoiceMarkSent', isEst ? { estimateId: d.id, sendMethod: 'SHARED_LINK' } : { invoiceId: d.id, sendMethod: 'SHARED_LINK' });
  }
  return d;
}

/** Records that the customer accepted an estimate (e.g. by phone). Nothing is sent. */
export async function acceptEstimate(docId) {
  const d = db.prepare(`SELECT * FROM wave_docs WHERE id = ? AND kind = 'estimate'`).get(docId);
  if (!d) throw new Error('Unknown estimate');
  if (d.status === 'DRAFT') await mutate('estimateApprove', { estimateId: d.id });
  if (!['SENT', 'VIEWED'].includes(d.status)) await mutate('estimateMarkSent', { estimateId: d.id, sendMethod: 'MARKED_SENT' });
  await mutate('estimateMarkAccepted', { estimateId: d.id });
  return { estimate: d.number, customer: d.customer_name };
}

/** Placeholder shown in the editable message; replaced by the real link when sent. */
export const linkToken = (d) => `[${d.kind} #${d.number} link]`;

const money = (n) => `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Default text/email for sending one or more estimates/invoices to a contact. */
export function composeDocMessage(contact, unsorted, channel) {
  const docs = [...unsorted].sort((a, b) => Number(a.number) - Number(b.number));
  const first = contact.first_name || 'there';
  const allInvoices = docs.every((d) => d.kind === 'invoice');
  const noun = allInvoices ? 'invoice' : 'estimate';
  const label = (d) => {
    const what = d.subhead.replace(/^option\s*\d+\s*[:\-–]\s*/i, '') || (d.title && d.title !== 'Estimate' && d.title !== 'Invoice' ? d.title : (d.items || '').split(';')[0].split('.')[0].trim());
    return `${what || (d.kind === 'invoice' ? `Invoice #${d.number}` : `Estimate #${d.number}`)} (${money(d.total)})`;
  };
  const links = docs.map((d, i) => `${docs.length > 1 ? `Option ${i + 1} - ` : ''}${label(d)}: ${linkToken(d)}`).join('\n\n');
  const close = allInvoices
    ? 'You can pay online right from the link. Thanks again for your business!'
    : `You can review and accept ${docs.length > 1 ? 'either one' : 'it'} right from the link. Let me know if you have any questions!`;
  if (channel === 'sms') {
    // Estimates also carry a one-time question about getting our deals (asked once per person).
    const ask = !allInvoices && shouldAsk(contact);
    return { subject: '', asked: ask, body: `Hi ${first}, ${intro()}. Here ${docs.length > 1 ? `are your ${noun}s` : `is your ${noun}`}:\n\n${links}\n\n${close}${ask ? `\n\n${askLine()}` : ''}` };
  }
  return {
    subject: `Your ${noun}${docs.length > 1 ? 's' : ''} from ${business().name}`,
    body: `Hi ${first},\n\nThank you for reaching out. Here ${docs.length > 1 ? `are your ${noun}s` : `is your ${noun}`}:\n\n${links}\n\n${close}\n\n${signature()}`,
  };
}

/** The customer-facing link for an estimate/invoice, straight from Wave. */
async function viewUrl(d) {
  const { businessId } = requireWave();
  const field = d.kind === 'estimate' ? 'estimate' : 'invoice';
  const r = await gql(`query($b: ID!, $id: ID!) { business(id: $b) { ${field}(id: $id) { viewUrl } } }`, { b: businessId, id: d.id });
  const url = r.business[field]?.viewUrl;
  if (!url) throw new Error(`No customer link for ${d.kind} #${d.number}`);
  return url;
}

/**
 * Sends estimates/invoices to a contact by text or email:
 * makes them viewable, swaps each [estimate #N link] placeholder for the real link, and queues it.
 * Texts go as service messages (the customer asked for this), so opt-outs still
 * apply but marketing consent isn't required.
 */
export async function sendDocs({ contactId, docIds, channel, subject = '', body }) {
  const crm = await import('./crm.js');
  const contact = crm.getContact(contactId);
  if (!contact) throw new Error('Unknown contact');
  requireBusinessName();
  // Checked before anything changes in Wave.
  const blocked = crm.ineligibleReason(contact, channel, undefined, 'service');
  if (blocked) throw new Error(`Not sending: ${blocked}`);
  if (channel === 'sms' && !contact.phone) throw new Error('This contact has no phone number');
  if (channel === 'email' && !contact.email) throw new Error('This contact has no email address');
  const docs = docIds.map((id) => db.prepare('SELECT * FROM wave_docs WHERE id = ?').get(id));
  if (docs.some((d) => !d)) throw new Error('Unknown Wave document (sync may be behind)');
  let text = body ?? composeDocMessage(contact, docs, channel).body;
  for (const d of docs) {
    await shareDoc(d.id);
    text = text.replaceAll(linkToken(d), await viewUrl(d));
  }
  if (/\[(estimate|invoice) #\S+ link\]/.test(text)) throw new Error('The message has a link placeholder for a document that was not selected');
  let queued;
  if (channel === 'sms') {
    const k = crm.createCampaign({ name: `${docs.map((d) => `${d.kind} #${d.number}`).join(', ')} to ${contact.first_name} ${contact.last_name}`.trim(),
      channel: 'sms', body: text, purpose: 'service', contact_ids: [contact.id] });
    queued = crm.launchCampaign(k.id);
  } else {
    queued = crm.queueOne({ channel: 'email', contact_id: contact.id, subject: subject || composeDocMessage(contact, docs, 'email').subject, body: text });
  }
  return { to: channel === 'sms' ? contact.phone : contact.email, docs: docs.map((d) => `${d.kind} #${d.number}`), queued };
}

/** Wave customers that are not real (test customers): never synced into the CRM. */
export const ignoredCustomers = () => kvGet('wave.ignoreCustomers', []);

/** Ignores a Wave customer and everything billed to them; deletes the contact the sync made for them. */
export function ignoreCustomer(waveCustomerId) {
  kvSet('wave.ignoreCustomers', [...new Set([...ignoredCustomers(), waveCustomerId])]);
  const contact = db.prepare('SELECT id, notes FROM contacts WHERE wave_customer_id = ?').get(waveCustomerId);
  let deletedContact = false;
  if (contact) {
    // Only delete contacts the Wave sync created; real ones just get unlinked.
    if (contact.notes.startsWith('Added from Wave.')) {
      db.prepare('DELETE FROM contacts WHERE id = ?').run(contact.id);
      deletedContact = true;
    } else {
      db.prepare('UPDATE contacts SET wave_customer_id = NULL, stage = \'\' WHERE id = ?').run(contact.id);
    }
  }
  const docs = db.prepare('DELETE FROM wave_docs WHERE wave_customer_id = ?').run(waveCustomerId).changes;
  return { waveCustomerId, deletedContact, docsRemoved: docs };
}

/** Finds a mirrored estimate by Wave id or estimate number. */
export function findEstimate(ref) {
  const d = db.prepare(`SELECT * FROM wave_docs WHERE kind = 'estimate' AND (id = ? OR number = ?)`).get(String(ref), String(ref));
  if (!d) throw new Error(`No Wave estimate ${ref} (sync may be behind; try again in a few minutes)`);
  return d;
}

/**
 * Creates a DRAFT invoice in Wave copying an accepted estimate's line items and
 * discounts. Not sent to the customer. Refuses if a matching invoice already exists.
 */
export async function draftInvoiceFromEstimate(ref) {
  const { businessId } = requireWave();
  const local = findEstimate(ref);
  if (!['ACCEPTED', 'APPROVED'].includes(local.status)) {
    throw new Error(`Estimate #${local.number} is ${local.status.toLowerCase()}, not accepted`);
  }
  const dup = db.prepare(`SELECT number, status FROM wave_docs WHERE kind = 'invoice' AND wave_customer_id = ?
                          AND doc_date >= ? AND abs(total - ?) < 1`).get(local.wave_customer_id, local.doc_date, local.total);
  if (dup) throw new Error(`Invoice #${dup.number} (${dup.status.toLowerCase()}) already matches estimate #${local.number}`);

  const { business } = await gql(`query($b: ID!, $e: ID!) { business(id: $b) { estimate(id: $e) {
      id estimateNumber title memo customer { id }
      items { description quantity unitPrice product { id } taxes { salesTax { id } amount { value } } }
      discounts { name ... on FixedEstimateDiscount { amount } ... on PercentageEstimateDiscount { percentage } }
    } } }`, { b: businessId, e: local.id });
  const est = business.estimate;
  const input = {
    businessId,
    customerId: est.customer.id,
    status: 'DRAFT',
    title: est.title || undefined,
    memo: [est.memo, `From estimate #${est.estimateNumber}.`].filter(Boolean).join('\n'),
    items: est.items.map((i) => ({
      productId: i.product.id,
      description: i.description ?? '',
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      taxes: i.taxes.map((t) => ({ salesTaxId: t.salesTax.id })),
    })),
    discounts: (est.discounts ?? []).map((d) => (d.percentage != null
      ? { discountType: 'PERCENTAGE', name: d.name ?? 'Discount', percentage: d.percentage }
      : { discountType: 'FIXED', name: d.name ?? 'Discount', amount: d.amount })),
  };
  const out = await gql(`mutation($input: InvoiceCreateInput!) { invoiceCreate(input: $input) {
      didSucceed inputErrors { path message }
      invoice { id invoiceNumber status viewUrl total { value } }
    } }`, { input });
  const r = out.invoiceCreate;
  if (!r.didSucceed) throw new Error(`Wave refused: ${r.inputErrors.map((e) => `${e.path?.join('.')}: ${e.message}`).join('; ')}`);
  const inv = r.invoice;
  if (Math.abs(Number(inv.total.value) - local.total) >= 0.01) {
    // Totals should match exactly; flag it rather than silently trusting it.
    inv.warning = `Draft total $${inv.total.value} differs from estimate $${local.total}; review before sending.`;
  }
  return { estimate: local.number, customer: local.customer_name, invoice: inv };
}
