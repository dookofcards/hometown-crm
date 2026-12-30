// Run with `npm test`. Uses a throwaway database and config (see scripts/run-tests.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as crm from '../src/crm.js';
import { db } from '../src/db.js';
import { recordText, isIgnored } from '../src/sync.js';
import { wantsUnsubscribe, replyText } from '../src/email-inbox.js';
import { hourIn, dayStartUtc, paths } from '../src/config.js';

const ingestItem = (i) => recordText({ id: i.id, phone: i.otherNumber, direction: i.direction === 'Inbound' ? 'in' : 'out', body: i.body, at: i.timeStamp });

test('runs against a throwaway database', () => {
  assert.notEqual(paths.db, undefined);
  assert.match(paths.db, /crm-test-/);
});

test('phone and email normalization', () => {
  assert.equal(crm.normalizePhone('(555) 555-0123'), '+15555550123');
  assert.equal(crm.normalizePhone('1-555-555-0123'), '+15555550123');
  assert.throws(() => crm.normalizePhone('123'));
  assert.equal(crm.normalizeEmail(' Foo@Example.COM '), 'foo@example.com');
  assert.throws(() => crm.normalizeEmail('nope'));
});

test('templates with fallbacks', () => {
  assert.equal(crm.render('Hi {{first_name|there}}!', { first_name: '', last_name: '' }), 'Hi there!');
  assert.equal(crm.render('Hi {{ name }}', { first_name: 'Ann', last_name: 'Lee' }), 'Hi Ann Lee');
});

test('upsert matches by phone, then email; tags replace vs add', () => {
  const a = crm.upsertContact({ first_name: 'Ann', phone: '5555550001', tags: ['lead'] });
  assert.equal(a.created, true);
  const b = crm.upsertContact({ phone: '+15555550001', email: 'ann@example.com', add_tags: ['fall-cleanup'] });
  assert.equal(b.id, a.id);
  assert.deepEqual(crm.getContact(a.id).tags.sort(), ['fall-cleanup', 'lead']);
  const c = crm.upsertContact({ email: 'ANN@example.com', tags: ['customer'] });
  assert.equal(c.id, a.id);
  assert.deepEqual(crm.getContact(a.id).tags, ['customer']);
});

test('SMS campaigns skip contacts without consent or opted out', () => {
  const yes = crm.upsertContact({ first_name: 'Yes', phone: '5555550010', tags: ['blast'], sms_consent: true, consent_source: 'test' }).id;
  crm.upsertContact({ first_name: 'NoConsent', phone: '5555550011', tags: ['blast'] });
  crm.upsertContact({ first_name: 'Out', phone: '5555550012', tags: ['blast'], sms_consent: true, sms_opt_out: true, consent_source: 'test' });
  const k = crm.createCampaign({ name: 't', channel: 'sms', body: 'Hi {{first_name}}', tags: ['blast'] });
  const p = crm.previewCampaign(k.id);
  assert.equal(p.will_send, 1);
  assert.match(p.samples[0].body, /Reply STOP to opt out\./);
  const launched = crm.launchCampaign(k.id);
  assert.equal(launched.queued, 1);
  assert.equal(launched.skipped, 2);
  assert.throws(() => crm.launchCampaign(k.id), /already/);
  // Opting out after launch cancels the queued text.
  crm.setOptOut('555-555-0010', 'sms');
  assert.equal(crm.campaignStats(k.id).cancelled, 1);
  assert.equal(crm.getContact(yes).sms_opt_out, 1);
});

test('one-off messages respect opt-outs', () => {
  crm.upsertContact({ phone: '5555550020', sms_consent: true, sms_opt_out: true, consent_source: 'test' });
  assert.throws(() => crm.queueOne({ channel: 'sms', to: '5555550020', body: 'x' }), /opted out/);
});

test('bulk consent by tag never touches opted-out contacts', () => {
  crm.upsertContact({ phone: '5555550030', tags: ['grp'] });
  crm.upsertContact({ phone: '5555550031', tags: ['grp'], sms_opt_out: true });
  assert.equal(crm.setConsent({ tag: 'grp', channel: 'sms', consent: true, source: 'test' }).updated, 1);
});

test('CSV import with name splitting, consent column and errors', () => {
  const r = crm.importCsv('Name,Phone,Email,Tags,SMS Consent\n"Joe Q Public",555-555-0040,joe@x.com,a;b,yes\nBad,12,,,\n', { tags: ['csv'] });
  assert.equal(r.created, 1);
  assert.equal(r.errors.length, 1);
  const joe = crm.listContacts({ query: 'joe@x.com' }).contacts[0];
  assert.equal(joe.first_name, 'Joe');
  assert.equal(joe.last_name, 'Q Public');
  assert.equal(joe.sms_consent, 1);
  assert.deepEqual(joe.tags.sort(), ['a', 'b', 'csv']);
});

test('incoming texts: STOP opts out once, START lifts it, bots are not leads', () => {
  const mk = (id, body, from = '+15555550050') => ({
    id, itemType: 'SMS', direction: 'Inbound', otherNumber: from, body, epochTime: String(Date.now()), timeStamp: new Date().toISOString(),
  });
  const first = ingestItem(mk('a', 'Hi, do you do cleanups?'));
  assert.equal(first.newContact, '+15555550050');
  assert.equal(ingestItem(mk('b', 'Stop by anytime')).optOut, undefined);
  assert.equal(ingestItem(mk('c', 'STOP')).optOut, '+15555550050');
  assert.equal(ingestItem(mk('c', 'STOP')).inserted, false);
  assert.equal(ingestItem(mk('d', 'start')).optIn, '+15555550050');
  const c = crm.listContacts({ query: '5555550050' }).contacts[0];
  assert.equal(c.sms_opt_out, 0);
  assert.equal(c.sms_consent, 0, 'START must not grant marketing consent');
  assert.ok(isIgnored('+18885550234'));
  assert.equal(ingestItem(mk('e', 'Your code is 1234', '+18885550234')).newContact, undefined);
  assert.equal(crm.contactHistory(c.id).length, 4);
});

test('email unsubscribe detection ignores quoted footers', () => {
  assert.equal(wantsUnsubscribe('Re: x', 'Please remove me from your list'), true);
  assert.equal(wantsUnsubscribe('unsubscribe', ''), true);
  assert.equal(wantsUnsubscribe('Re: x', 'Book me!\n\nOn Tue Sam wrote:\n> Reply UNSUBSCRIBE to stop'), false);
  assert.equal(wantsUnsubscribe('Re: x', 'Book me!\nAcme Home Services\nReply UNSUBSCRIBE to stop receiving these emails.'), false);
  assert.equal(wantsUnsubscribe('Re: x', 'Can you stop by Tuesday?'), false);
  assert.equal(replyText('new\n> old'), 'new');
});

test('timezone helpers follow Eastern time incl. DST', () => {
  assert.equal(hourIn('America/New_York', new Date('2026-10-21T17:31:00Z')), 13);
  assert.equal(hourIn('America/New_York', new Date('2026-11-15T03:30:00Z')), 22);
  assert.equal(dayStartUtc('America/New_York', new Date('2026-10-21T21:00:00Z')), '2026-10-21 04:00:00');
  assert.equal(dayStartUtc('America/New_York', new Date('2026-11-15T03:30:00Z')), '2026-11-14 05:00:00');
});

test.after(() => db.close());

test('needs-reply ignores thank-yous and reactions, keeps real questions', () => {
  const id = crm.upsertContact({ first_name: 'Q', phone: '5555550060' }).id;
  const at = (min) => new Date(Date.now() - min * 60000).toISOString();
  const add = (ext, dir, body, min) => db.prepare(`INSERT INTO activity (contact_id, address, kind, direction, body, at, source, external_id)
    VALUES (?, '+15555550060', 'sms', ?, ?, ?, 'test', ?)`).run(id, dir, body, at(min), ext);
  add('n1', 'out', 'Here is your quote', 30);
  add('n2', 'in', 'Could you provide some other names?', 20);
  add('n3', 'in', '​👍​ to “Here is your quote”', 10);
  const r = crm.needsReply().find((x) => x.contact_id === id);
  assert.match(r.body, /other names/);
  add('n4', 'out', 'Sure: Bob at 555-1234', 5);
  add('n5', 'in', 'Thank you so much!', 1);
  assert.equal(crm.needsReply().find((x) => x.contact_id === id), undefined);
});

test('Wave pipeline stage from estimates and invoices', async () => {
  const { stageFor } = await import('../src/wave-sync.js');
  const est = (status, doc_date) => ({ kind: 'estimate', status, doc_date, amount_due: 0 });
  const inv = (status, doc_date, amount_due = 0) => ({ kind: 'invoice', status, doc_date, amount_due });
  assert.equal(stageFor([]), '');
  assert.equal(stageFor([est('SENT', '2026-10-01')]), 'quoted');
  assert.equal(stageFor([est('VIEWED', '2026-10-01'), est('DRAFT', '2026-10-05')]), 'quoted');
  assert.equal(stageFor([est('ACCEPTED', '2026-10-01')]), 'booked');
  assert.equal(stageFor([est('EXPIRED', '2026-01-01')]), 'expired', 'long-expired quote');
  assert.equal(stageFor([{ ...est('EXPIRED', '2026-10-01'), due_date: new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10) }]), 'quoted', 'recently expired quote is still worth chasing');
  assert.equal(stageFor([est('CONVERTED', '2026-10-01'), inv('PAID', '2026-10-05')]), 'paid');
  assert.equal(stageFor([inv('PAID', '2026-05-01'), est('EXPIRED', '2026-05-20')]), 'paid', 'old lapsed quote keeps a paying customer as paid');
  // An unpaid invoice wins over a newer quote.
  assert.equal(stageFor([inv('VIEWED', '2026-10-01', 700), est('SENT', '2026-10-10')]), 'invoiced');
});

test('quote follow-ups: timing, channel, replies, ignore list, max count', async () => {
  const { planFollowUps } = await import('../src/followups.js');
  const { setDocIgnored } = await import('../src/wave-actions.js');
  const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString();
  const mkContact = (phone, extra) => crm.upsertContact({ first_name: 'F' + phone.slice(-2), phone, ...extra }).id;
  const mkQuote = (id, contactId, sentDaysAgo) => db.prepare(`INSERT INTO wave_docs (id, kind, number, wave_customer_id, contact_id, customer_name, status, items, total, doc_date, last_sent_at, view_url)
    VALUES (?, 'estimate', ?, ?, ?, 'Cust', 'SENT', 'Fall cleanup; haul away', 500, ?, ?, 'https://wave/x')`)
    .run(id, id, 'c-' + id, contactId, daysAgo(sentDaysAgo).slice(0, 10), daysAgo(sentDaysAgo));

  const emailC = mkContact('5555550070', { email: 'q70@example.com' });
  const noConsent = mkContact('5555550071');
  const smsOk = mkContact('5555550072', { sms_consent: true, consent_source: 'test' });
  const replied = mkContact('5555550073', { email: 'q73@example.com' });
  mkQuote('E70', emailC, 4);
  mkQuote('E71', noConsent, 4);
  mkQuote('E72', smsOk, 4);
  mkQuote('E73', replied, 4);
  mkQuote('E74', emailC, 1);
  mkQuote('E75', emailC, 10);
  db.prepare(`INSERT INTO activity (contact_id, address, kind, direction, body, at, source, external_id)
              VALUES (?, '+15555550073', 'sms', 'in', 'Can we do it Saturday?', ?, 'test', 'fu-r')`).run(replied, daysAgo(2));
  setDocIgnored('E75');

  const { due, skipped } = planFollowUps();
  const byEst = Object.fromEntries(due.map((d) => [d.estimate, d]));
  // Service follow-ups prefer a text, and don't need marketing consent.
  assert.equal(byEst.E70.channel, 'sms');
  assert.equal(byEst.E71.channel, 'sms');
  assert.match(byEst.E70.body, /fall cleanup \(\$500\.00\)/);
  assert.match(byEst.E70.body, /https:\/\/wave\/x/);
  assert.equal(byEst.E70.enabled, false, 'automatic follow-ups are off by default');
  const why = Object.fromEntries(skipped.map((s) => [s.estimate, s.reason]));
  assert.match(why.E73, /replied/);
  assert.match(why.E74, /next follow-up/);
  assert.match(why.E75, /ignored/);

  // Step 2 is the "earn your business" message; email when asked for.
  const { composeFollowUp, saveSettings } = await import('../src/followups.js');
  db.prepare(`INSERT INTO followups (estimate_id, contact_id, channel, at) VALUES ('E70', ?, 'sms', ?)`).run(emailC, daysAgo(10).replace('T', ' ').slice(0, 19));
  const step2 = composeFollowUp('E70', 'email');
  assert.equal(step2.step, 2);
  assert.match(step2.subject, /earn your business/i);
  assert.match(step2.body, /anything we can do/i);

  // Max reached: stop.
  db.prepare(`INSERT INTO followups (estimate_id, contact_id, channel, at) VALUES ('E70', ?, 'sms', ?), ('E70', ?, 'sms', ?)`)
    .run(emailC, daysAgo(8).replace('T', ' ').slice(0, 19), emailC, daysAgo(6).replace('T', ' ').slice(0, 19));
  assert.match(planFollowUps().skipped.find((s) => s.estimate === 'E70').reason, /already followed up 3x/);

  // Settings are clamped and saved.
  const s = saveSettings({ quotes: { enabled: true, firstAfterDays: 999, max: 9, channel: 'fax' } });
  assert.deepEqual([s.quotes.enabled, s.quotes.firstAfterDays, s.quotes.max, s.quotes.channel], [true, 60, 3, 'auto']);
  saveSettings({ quotes: { enabled: false } });
});

test('invoice reminders: kind wording, unpaid only, opt-outs honored', async () => {
  const { planFollowUps, composeFollowUp } = await import('../src/followups.js');
  const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString();
  const c1 = crm.upsertContact({ first_name: 'Pat', phone: '5555550090' }).id;
  const c2 = crm.upsertContact({ first_name: 'Out', phone: '5555550091', sms_opt_out: true }).id;
  const inv = (id, cid, status, due) => db.prepare(`INSERT INTO wave_docs (id, kind, number, wave_customer_id, contact_id, customer_name, status, total, amount_due, doc_date, last_sent_at, view_url)
    VALUES (?, 'invoice', ?, ?, ?, 'Cust', ?, 300, ?, ?, ?, 'https://wave/i')`).run(id, id, 'c-' + id, cid, status, due, daysAgo(6).slice(0, 10), daysAgo(6));
  inv('I1', c1, 'SENT', 300); inv('I2', c1, 'PAID', 0); inv('I3', c2, 'VIEWED', 300);
  const { due, skipped } = planFollowUps();
  assert.ok(due.some((d) => d.number === 'I1'));
  assert.ok(!due.some((d) => d.number === 'I2'), 'paid invoices are never chased');
  assert.ok(skipped.some((s) => s.number === 'I3') || !due.some((d) => d.number === 'I3'), 'opted-out contact is not texted');
  const m = composeFollowUp('I1');
  assert.match(m.body, /^Hi Pat, .*friendly reminder that invoice #I1 for \$300\.00/);
});

test('every source file parses (catches broken edits in files tests do not import)', async () => {
  const { readdirSync } = await import('node:fs');
  const { spawnSync } = await import('node:child_process');
  const files = ['src', 'src/providers', 'scripts'].flatMap((dir) =>
    readdirSync(new URL(`../${dir}/`, import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => `${dir}/${f}`));
  for (const f of files) {
    const r = spawnSync(process.execPath, ['--check', f], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
    assert.equal(r.status, 0, `${f}: ${r.stderr}`);
  }
});

test('service messages: hand-picked, no marketing consent needed, opt-outs still honored', () => {
  const booked = crm.upsertContact({ first_name: 'Svc', phone: '5555550080' }).id;
  const stopped = crm.upsertContact({ first_name: 'Stop', phone: '5555550081', sms_opt_out: true }).id;
  assert.throws(() => crm.createCampaign({ name: 'x', channel: 'sms', body: 'hi', purpose: 'service' }), /hand-picked/);
  const k = crm.createCampaign({ name: 'Visit notice', channel: 'sms', body: 'See you Friday', purpose: 'service', contact_ids: [booked, stopped] });
  const p = crm.previewCampaign(k.id);
  assert.equal(p.will_send, 1);
  assert.equal(p.skipped_reasons['opted out of SMS'], 1);
  // The same people as marketing are blocked for lack of consent.
  const mk = crm.createCampaign({ name: 'Promo', channel: 'sms', body: 'Sale', contact_ids: [booked] });
  assert.equal(crm.previewCampaign(mk.id).will_send, 0);
});

test('dashboard app script parses and is loaded by the page', async () => {
  const { readFileSync } = await import('node:fs');
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('<script src="/app.js"></script>'), 'index.html loads /app.js');
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.doesNotThrow(() => new Function(js));
});

test('accepted work not yet billed keeps a past customer booked', async () => {
  const { stageFor } = await import('../src/wave-sync.js');
  const d = (kind, status, doc_date, total, amount_due = 0) => ({ kind, status, doc_date, total, amount_due });
  // One estimate converted and paid, a second one accepted but not invoiced.
  assert.equal(stageFor([d('estimate', 'CONVERTED', '2026-10-03', 700), d('invoice', 'PAID', '2026-10-11', 700),
    d('estimate', 'ACCEPTED', '2026-10-03', 550)]), 'booked');
  // Once the second one is invoiced and paid, they're paid again.
  assert.equal(stageFor([d('estimate', 'ACCEPTED', '2026-10-03', 550), d('invoice', 'PAID', '2026-11-05', 550)]), 'paid');
});

test('consent needs a source and is logged with proof', () => {
  assert.throws(() => crm.upsertContact({ phone: '5555550090', sms_consent: true }), /how they agreed/);
  const id = crm.upsertContact({ phone: '5555550090', sms_consent: true, consent_source: 'Website quote form: ticked the offers box' }).id;
  const c = crm.getContact(id);
  assert.equal(c.sms_consent, 1);
  assert.equal(c.sms_consent_source, 'Website quote form: ticked the offers box');
  assert.ok(c.sms_consent_at);
  assert.throws(() => crm.setConsent({ contact_ids: [id], channel: 'email', consent: true }), /how these people agreed/);
  crm.upsertContact({ id, sms_consent: false });
  crm.setOptOut('5555550090', 'sms', true, { source: 'replied STOP', evidence: 'STOP' });
  assert.deepEqual(crm.consentHistory(id).map((x) => x.action), ['opted_out', 'withdrawn', 'granted']);
  assert.equal(crm.getContact(id).sms_consent_source, '');
});

test('YES counts as consent only right after our offers ask; plain-word opt-outs', () => {
  const phone = '+15555550095';
  let t = Date.now() - 60000;
  const mk = (id, body, direction = 'Inbound') => ({ id, itemType: 'SMS', direction, otherNumber: phone, body, epochTime: String(t += 1000), timeStamp: new Date(t).toISOString() });
  ingestItem(mk('y1', 'Hi can you quote a cleanup?'));
  const id = crm.getContact(crm.listContacts({ query: '5555550095' }).contacts[0].id).id;
  ingestItem(mk('y2', 'Can we come Tuesday? Reply YES to confirm', 'Outbound'));
  assert.equal(ingestItem(mk('y3', 'Yes')).consent, undefined, 'a YES to a scheduling question is not marketing consent');
  assert.equal(crm.getContact(id).sms_consent, 0);
  ingestItem(mk('y4', 'Here is your estimate. P.S. Want a heads-up text when spring cleanup booking opens, plus the occasional seasonal deal? Reply YES.', 'Outbound'));
  assert.equal(ingestItem(mk('y5', 'Yes please!')).consent, phone);
  const c = crm.getContact(id);
  assert.equal(c.sms_consent, 1);
  assert.match(c.sms_consent_source, /replied YES/);
  assert.match(crm.consentHistory(id)[0].evidence, /seasonal deal[\s\S]*Yes please!/);

  assert.equal(ingestItem(mk('y6', 'Not interested, thanks')).flagged, phone);
  assert.equal(crm.getContact(id).sms_opt_out, 0, 'soft replies are only flagged');
  assert.equal(ingestItem(mk('y7', 'Please stop texting me')).optOut, phone);
  assert.equal(crm.getContact(id).sms_opt_out, 1);
  assert.equal(ingestItem(mk('y8', "Don't stop the work, we love it")).optOut, undefined);
});

test('opt-out review: undo lifts an automatic opt-out', async () => {
  const { reviewList, resolveReview } = await import('../src/consent.js');
  const item = reviewList().find((x) => x.phone === '+15555550095' && x.kind === 'opted_out');
  assert.ok(item);
  resolveReview(item.id, 'undo');
  assert.equal(crm.listContacts({ query: '5555550095' }).contacts[0].sms_opt_out, 0);
  assert.ok(!reviewList().some((x) => x.id === item.id));
});

test('estimate texts ask about deals once per person, never on invoices', async () => {
  const { composeDocMessage } = await import('../src/wave-actions.js');
  const doc = { id: 'e1', kind: 'estimate', number: '5', total: 100, subhead: 'Cleanup', title: '', items: '' };
  const fresh = crm.getContact(crm.upsertContact({ first_name: 'Ask', phone: '5555550099' }).id);
  const m = composeDocMessage(fresh, [doc], 'sms');
  assert.equal(m.asked, true);
  assert.match(m.body, /text YES/);
  assert.equal(composeDocMessage(fresh, [{ ...doc, kind: 'invoice' }], 'sms').asked, false);
  assert.equal(composeDocMessage(fresh, [doc], 'email').asked, undefined);
  // +15555550095 was already asked in an earlier test: no second ask.
  const askedBefore = crm.listContacts({ query: '5555550095' }).contacts[0];
  assert.equal(composeDocMessage({ ...askedBefore, sms_consent: 0 }, [doc], 'sms').asked, false);
});

test('the offers question and "I\'m interested" replies are recognized', async () => {
  const { isConsentAsk, askLine, handleInboundText } = await import('../src/consent.js');
  assert.ok(isConsentAsk(askLine()));
  assert.ok(isConsentAsk('we sometimes do 20% off hardscaping, text me yes if you want in'));
  assert.ok(!isConsentAsk('Can we come Tuesday? Reply YES to confirm'));
  const phone = '+15555550098';
  const id = crm.upsertContact({ first_name: 'Int', phone }).id;
  db.prepare(`INSERT INTO activity (contact_id, address, kind, direction, body, at, source, external_id) VALUES (?,?,?,?,?,?,?,?)`)
    .run(id, phone, 'sms', 'out', `Here is your estimate.\n\n${askLine()}`, new Date(Date.now() - 60000).toISOString(), 'test', 'ask-98');
  assert.equal(handleInboundText({ phone, contactId: id, body: 'Not interested', at: new Date().toISOString() }).consent, undefined);
  assert.equal(handleInboundText({ phone, contactId: id, body: "I'm interested!", at: new Date().toISOString() }).consent, phone);
  assert.equal(crm.getContact(id).sms_consent, 1);
});

test('notes: add, pin, edit, attach to a job, removed with the contact', async () => {
  const jobs = await import('../src/jobs.js');
  const cid = crm.upsertContact({ first_name: 'Nora', phone: '5555550101', address: '1 Elm St' }).id;
  assert.throws(() => jobs.addNote({ contact_id: cid, body: '   ' }), /Write something/);
  const a = jobs.addNote({ contact_id: cid, body: 'Wants leaves gone before Thanksgiving', author: 'Sam' });
  const b = jobs.addNote({ contact_id: cid, body: 'Gate code 4321' });
  jobs.updateNote(b.id, { pinned: true });
  assert.deepEqual(jobs.listNotes(cid).map((n) => n.id), [b.id, a.id], 'pinned first');
  assert.ok(jobs.updateNote(a.id, { body: 'Wants leaves gone by Nov 20' }).updated_at);
  const other = crm.upsertContact({ phone: '5555550102' }).id;
  const j = jobs.saveJob({ contact_id: other, title: 'x' });
  assert.throws(() => jobs.addNote({ contact_id: cid, job_id: j.id, body: 'hi' }), /someone else/);
  crm.deleteContact(cid);
  assert.equal(jobs.listNotes(cid).length, 0);
});

test('jobs: save, schedule buckets, from an estimate, done', async () => {
  const jobs = await import('../src/jobs.js');
  const cid = crm.upsertContact({ first_name: 'Jay', phone: '5555550103', address: '9 Oak Rd' }).id;
  const t = jobs.today();
  const plus = (n) => { const d = new Date(`${t}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  assert.throws(() => jobs.saveJob({ contact_id: cid, title: 'x', date: '11/14/2026' }), /Date must/);
  const j1 = jobs.saveJob({ contact_id: cid, title: 'Fall cleanup', date: t, measurements: 'Front 20x30' });
  assert.equal(j1.address, '9 Oak Rd', 'address defaults to the contact');
  const late = jobs.saveJob({ contact_id: cid, title: 'Old job', date: plus(-3) });
  const running = jobs.saveJob({ contact_id: cid, title: 'Long job', date: plus(-1), days: 3 });
  const later = jobs.saveJob({ contact_id: cid, title: 'Spring', date: plus(30) });
  const nodate = jobs.saveJob({ contact_id: cid, title: 'Someday' });
  const s = jobs.schedule();
  const ids = (l) => l.map((j) => j.id);
  assert.ok(ids(s.overdue).includes(late.id));
  assert.ok(!ids(s.overdue).includes(running.id), 'a multi-day job still running is not overdue');
  assert.ok(ids(s.this_week).includes(j1.id) && ids(s.this_week).includes(running.id));
  assert.ok(ids(s.later).includes(later.id));
  assert.ok(ids(s.unscheduled).includes(nodate.id));
  jobs.saveJob({ id: late.id, status: 'done' });
  const s2 = jobs.schedule();
  assert.ok(!ids(s2.overdue).includes(late.id) && ids(s2.done).includes(late.id));
  assert.ok(jobs.getJob(late.id).done_at);

  db.prepare(`INSERT INTO wave_docs (id, kind, number, contact_id, customer_name, status, items, total, subhead) VALUES ('est-j','estimate','777',?,'Jay','ACCEPTED','Leaf removal from lawn and beds; Haul away debris',450,'Option 2: Full haul-away')`).run(cid);
  const draft = jobs.jobDraftFromEstimate('est-j');
  assert.equal(draft.title, 'Full haul-away');
  assert.equal(draft.scope, '- Leaf removal from lawn and beds\n- Haul away debris');
  assert.equal(draft.price, 450);
  const fromEst = jobs.saveJob(draft);
  assert.equal(fromEst.estimate_number, '777');
});

test('follow-ups: no stale catch-up after downtime; our own texts reset the clock', async () => {
  const f = await import('../src/followups.js');
  f.saveSettings({ quotes: { enabled: true, firstAfterDays: 3, againAfterDays: 4 } });
  const DAYMS = 86400000, iso = (ms) => new Date(ms).toISOString();
  const mk = (phone, num, sentDaysAgo) => {
    const cid = crm.upsertContact({ first_name: 'Mel' + num, phone }).id;
    db.prepare(`INSERT INTO wave_docs (id, kind, number, contact_id, customer_name, status, items, total, last_sent_at, view_url)
      VALUES (?, 'estimate', ?, ?, 'x', 'SENT', 'Cleanup', 500, ?, 'https://example.com/e')`).run('st-' + num, num, cid, iso(Date.now() - sentDaysAgo * DAYMS));
    return cid;
  };
  const plan = () => f.planFollowUps();
  const find = (p, num) => [...p.due, ...p.skipped].find((x) => x.number === num);

  mk('5555550111', '9001', 4); // due yesterday: fine
  mk('5555550112', '9002', 18); // due 15 days ago: the CRM was off
  assert.ok(plan().due.some((x) => x.number === '9001'));
  const stale = find(plan(), '9002');
  assert.ok(stale.missed && /missed its window/.test(stale.reason));
  assert.ok(f.composeFollowUp('st-9002').body, 'can still be sent by hand');

  const c3 = mk('5555550113', '9003', 4);
  db.prepare(`INSERT INTO activity (contact_id, address, kind, direction, body, at, source, external_id) VALUES (?, '+15555550113', 'sms', 'out', 'Hey, any questions?', ?, 'test', 'own-9003')`)
    .run(c3, iso(Date.now() - DAYMS));
  assert.match(find(plan(), '9003').reason, /next follow-up/, 'a text we sent by hand yesterday pushes it back');
  f.saveSettings({ quotes: { enabled: false } });
});

test('suppliers: add, filter by material, plain texts, kept out of blasts and the pipeline', async () => {
  const sup = await import('../src/suppliers.js');
  const jobs = await import('../src/jobs.js');
  // A supplier who once called in (auto-made lead) becomes a supplier, not a lead.
  const lead = crm.upsertContact({ phone: '5555550200', add_tags: ['twilio', 'new-lead'] }).id;
  const a = sup.saveSupplier({ company: 'Granite Yard', first_name: 'Dave', phone: '555-555-0200', carries: 'Mulch, Stone', delivers: true, sms_consent: true });
  assert.equal(a.id, lead);
  assert.deepEqual(crm.getContact(a.id).tags.sort(), ['supplier', 'twilio']);
  assert.deepEqual(a.carries, ['Mulch', 'Stone']);
  const b = sup.saveSupplier({ company: 'Paver Depot', email: 'sales@paver.example', carries: ['Pavers'], prefers: 'email' });
  assert.throws(() => sup.saveSupplier({ company: 'No Way To Reach' }), /phone number or email/);

  assert.deepEqual(sup.listSuppliers({ material: 'mulch' }).map((s) => s.id), [a.id]);
  assert.deepEqual(sup.listSuppliers({ query: 'paver' }).map((s) => s.id), [b.id]);
  assert.equal(sup.materials().find((m) => m.name === 'Mulch').count, 1);

  // Edit keeps the contact and replaces the supplier details.
  assert.deepEqual(sup.saveSupplier({ ...a, carries: ['Mulch', 'Loam'] }).carries, ['Mulch', 'Loam']);

  // No marketing consent needed, no STOP footer; email goes to the email-only one.
  const job = jobs.saveJob({ contact_id: crm.upsertContact({ first_name: 'Cust', phone: '5555550201' }).id, title: 'Beds', materials: '8 yards mulch' });
  const r = sup.messageSuppliers({ ids: [a.id, b.id], subject: 'Price & availability: mulch', body: 'Hi {{first_name|there}}, price on 8 yards mulch?', job_id: job.id, author: 'Sam' });
  assert.deepEqual(r.queued.map((q) => q.channel), ['sms', 'email']);
  const texts = db.prepare('SELECT * FROM messages WHERE id IN (?, ?) ORDER BY id').all(r.queued[0].message_id, r.queued[1].message_id);
  assert.equal(texts[0].body, 'Hi Dave, price on 8 yards mulch?');
  assert.equal(texts[1].body, 'Hi there, price on 8 yards mulch?');
  assert.match(jobs.getJob(job.id).notes[0].body, /Materials request sent to Granite Yard, Paver Depot:\nHi there, price/);
  assert.equal(sup.messageSuppliers({ ids: [b.id], channel: 'sms', body: 'hi' }).skipped[0].reason, 'no phone number');

  // Opt-outs still apply.
  crm.setOptOut('+15555550200', 'sms', true, { source: 'test' });
  assert.match(sup.messageSuppliers({ ids: [a.id], channel: 'sms', body: 'hi' }).skipped[0].reason, /opted out/);
  crm.setOptOut('+15555550200', 'sms', false, { source: 'test' });

  // Marketing blasts skip suppliers even with consent; pipeline leaves them out.
  crm.upsertContact({ id: a.id, sms_consent: true, consent_source: 'test' });
  const camp = crm.createCampaign({ name: 'promo', channel: 'sms', body: 'Sale!', contact_ids: [a.id] });
  assert.match(Object.keys(crm.previewCampaign(camp.id).skipped_reasons).join(), /supplier/);
  assert.ok(!Object.values(crm.pipeline()).flat().some((c) => c.id === a.id));

  assert.equal(sup.removeSupplier(b.id).removed, true);
  assert.equal(sup.getSupplier(b.id), null);
  assert.ok(crm.getContact(b.id), 'contact is kept');
});

test('messages use the business details, with or without an owner name', async () => {
  const { intro, signature, emailFooter } = await import('../src/business.js');
  assert.equal(intro(), "it's Sam with Acme");
  assert.equal(intro({ ownerName: '', shortName: 'Acme' }), 'this is Acme');
  assert.equal(signature(), 'Best,\nSam\nAcme Home Services\n(555) 555-0100');
  assert.match(emailFooter(), /Acme Home Services · 1 Main St.*\nReply UNSUBSCRIBE/);
  assert.equal(crm.render('{{intro}}', { first_name: '', last_name: '' }), "it's Sam with Acme");
});

test('nothing is sent before the business has a name; marketing email needs an address', async () => {
  const { saveConfig } = await import('../src/config.js');
  const id = crm.upsertContact({ first_name: 'Gate', phone: '5555550300', email: 'gate@example.com', tags: ['gate'], sms_consent: true, consent_source: 'test' }).id;
  saveConfig({ business: { name: '' } });
  assert.throws(() => crm.queueOne({ channel: 'sms', contact_id: id, body: 'x' }), /business name/);
  saveConfig({ business: { name: 'Acme Home Services', address: '' } });
  const k = crm.createCampaign({ name: 'e', channel: 'email', subject: 's', body: 'b', tags: ['gate'] });
  assert.throws(() => crm.launchCampaign(k.id), /postal address/);
  saveConfig({ business: { address: '1 Main St' } });
  assert.equal(crm.launchCampaign(k.id).queued, 1);
});

test('with texting off, texts are refused and follow-ups use email', async () => {
  const { saveConfig } = await import('../src/config.js');
  const { composeFollowUp } = await import('../src/followups.js');
  const id = crm.upsertContact({ first_name: 'Off', phone: '5555550310', email: 'off@example.com', sms_consent: true, consent_source: 'test' }).id;
  db.prepare(`INSERT INTO wave_docs (id, kind, number, contact_id, status, total, last_sent_at, view_url) VALUES ('off-1','estimate','810',?,'SENT',100,?,'https://example.com/e')`)
    .run(id, new Date(Date.now() - 4 * 86400000).toISOString());
  assert.equal(composeFollowUp('off-1').channel, 'sms');
  saveConfig({ sms: { provider: 'none' } });
  assert.throws(() => crm.queueOne({ channel: 'sms', contact_id: id, body: 'x' }), /texting is not set up/);
  const m = composeFollowUp('off-1');
  assert.equal(m.channel, 'email');
  assert.doesNotMatch(m.body + m.subject, /\{\{/, 'every fill-in is replaced');
  assert.equal(crm.status().sms.state, 'not_configured');
  saveConfig({ sms: { provider: 'twilio' } });
});

test('Twilio sync: replies, STOP, and texts the carrier never delivered', async () => {
  const { recordTwilioMessage } = await import('../src/sync.js');
  const report = () => ({ items: 0, newContacts: [], optOuts: [], optIns: [], undelivered: 0 });
  const mk = (sid, body, extra = {}) => ({ sid, body, direction: 'inbound', status: 'received', from: '+15555550320', to: '+15555550100', num_media: '0', date_sent: new Date().toUTCString(), ...extra });
  const r = report();
  recordTwilioMessage(mk('SM1', 'Do you do decks?'), r);
  recordTwilioMessage(mk('SM1', 'Do you do decks?'), r);
  assert.deepEqual([r.items, r.newContacts], [1, ['+15555550320']]);
  const c = crm.listContacts({ query: '5555550320' }).contacts[0];
  assert.deepEqual(c.tags.sort(), ['new-lead', 'twilio']);

  const out = { direction: 'outbound-api', from: '+15555550100', to: '+15555550320' };
  db.prepare(`INSERT INTO messages (contact_id, channel, to_addr, body, status, sent_at, external_id) VALUES (?, 'sms', '+15555550320', 'Yes we do', 'sent', datetime('now'), 'SM2')`).run(c.id);
  recordTwilioMessage(mk('SM2', 'Yes we do', { ...out, status: 'queued' }), r);
  recordTwilioMessage(mk('SM2', 'Yes we do', { ...out, status: 'sent' }), r);
  assert.equal(r.items, 2);
  recordTwilioMessage(mk('SM2', 'Yes we do', { ...out, status: 'undelivered', error_code: 30034 }), r);
  assert.equal(r.undelivered, 1);
  const m = db.prepare(`SELECT status, error FROM messages WHERE external_id = 'SM2'`).get();
  assert.equal(m.status, 'failed');
  assert.match(m.error, /not registered for business texting/);
  recordTwilioMessage(mk('SM3', 'STOP'), r);
  assert.deepEqual(r.optOuts, ['+15555550320']);
});

test('Twilio sending: test mode sends nothing; unclear failures are never retried', async (t) => {
  const { sendSms } = await import('../src/providers/twilio.js');
  const { NotConnectedError } = await import('../src/providers/errors.js');
  const { saveConfig } = await import('../src/config.js');
  let reply; let sent = null;
  t.mock.method(globalThis, 'fetch', async (url, opts) => { sent = opts.body?.toString(); return reply(); });
  const json = (status, body) => () => new Response(JSON.stringify(body), { status });
  assert.deepEqual(await sendSms('+15555550330', 'hi'), { dryRun: true });
  assert.equal(sent, null);
  saveConfig({ sms: { dryRun: false } });
  reply = json(201, { sid: 'SM9' });
  assert.deepEqual(await sendSms('+15555550330', 'hi'), { dryRun: false, id: 'SM9' });
  assert.match(sent, /To=%2B15555550330&From=%2B15555550100&Body=hi/);
  reply = json(429, {});
  await assert.rejects(sendSms('+15555550330', 'hi'), (e) => !e.noRetry);
  reply = json(401, {});
  await assert.rejects(sendSms('+15555550330', 'hi'), NotConnectedError);
  reply = json(400, { code: 21614 });
  await assert.rejects(sendSms('+15555550330', 'hi'), (e) => e.noRetry && /cannot receive texts/.test(e.message) && !/may have been sent/.test(e.message));
  reply = () => { throw new Error('socket hang up'); };
  await assert.rejects(sendSms('+15555550330', 'hi'), (e) => e.noRetry && /may have been sent/.test(e.message));
  saveConfig({ sms: { dryRun: true } });
});

test('settings: secrets never come back, wording resets, bad input is refused', async (t) => {
  const setup = await import('../src/setup.js');
  assert.doesNotMatch(JSON.stringify(setup.getSetup()), /password"|authToken|accountSid|"token/);
  assert.throws(() => setup.saveBusiness({ region: 'Ohio' }), /two-letter/);
  assert.throws(() => setup.saveWording({ emailFooter: 'Bye' }), /unsubscribe/);
  const standard = setup.getSetup().estimateTerms;
  assert.equal(setup.saveWording({ estimateTerms: 'Cash only' }).estimateTerms, 'Cash only');
  assert.equal(setup.saveWording({ estimateTerms: '' }).estimateTerms, standard);

  const biz = (id, name) => ({ node: { id, name, isPersonal: false } });
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ data: { businesses: { edges: [biz('b1', 'One'), biz('b2', 'Two')] } } })));
  const token = 'a'.repeat(30);
  assert.deepEqual((await setup.connectWave({ token })).choose.map((b) => b.name), ['One', 'Two']);
  assert.deepEqual((await setup.connectWave({ token, businessId: 'b2' })).wave, { businessName: 'Two' });
  assert.equal(setup.disconnect('wave').wave, null);
});

test('leaving test mode can throw away texts written during it', async () => {
  const setup = await import('../src/setup.js');
  crm.queueOne({ channel: 'sms', to: '5555550340', body: 'only a test' });
  assert.ok(setup.getSetup().sms.queued > 0);
  const s = setup.setTestMode({ on: false, discard: true });
  assert.deepEqual([s.sms.dryRun, s.sms.queued], [false, 0]);
  setup.setTestMode({ on: true });
});

test('texting by hand: texts wait for the owner, then count as sent; STOP can be logged', async () => {
  const { saveConfig } = await import('../src/config.js');
  saveConfig({ sms: { provider: 'manual' } });
  for (const m of crm.textsToSend()) crm.resolveManualText(m.id, false);
  const id = crm.upsertContact({ first_name: 'Han', phone: '5555550350', sms_consent: true, consent_source: 'test' }).id;
  const k = crm.createCampaign({ name: 'by hand', channel: 'sms', body: 'Hi {{first_name}}', contact_ids: [id] });
  crm.launchCampaign(k.id);
  const [m] = crm.textsToSend();
  assert.match(m.body, /^Hi Han/);
  crm.resolveManualText(m.id, true);
  assert.equal(crm.getCampaign(k.id).status, 'done');
  assert.equal(crm.campaignStats(k.id).sent, 1);
  assert.throws(() => crm.resolveManualText(m.id, true), /no longer waiting/);

  // An opt-out they typed in stops anything still waiting.
  crm.queueOne({ channel: 'sms', contact_id: id, body: 'One more thing' });
  assert.equal(recordText({ id: 'r1', phone: '+15555550350', direction: 'in', body: 'STOP', at: new Date().toISOString(), source: 'manual' }).optOut, '+15555550350');
  assert.equal(crm.textsToSend().length, 0);
  assert.equal(crm.status().sms_sync.state, 'manual');
  saveConfig({ sms: { provider: 'twilio' } });
  assert.throws(() => crm.resolveManualText(m.id, true), /automatically/);
});
