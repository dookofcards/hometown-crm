// A look around with made-up customers: `npm run demo`, then open http://localhost:3601.
// Uses its own data-demo/ folder (rebuilt each time). Nothing is sent and no accounts are used.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'data-demo');
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir);
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ dashboardPort: 3601,
  business: { name: 'Maple Street Home Repair', shortName: 'Maple Street Repair', ownerName: 'Sam', phone: '(555) 555-0100', address: '12 Maple St, Springfield, OH 45501', region: 'OH' } }));
fs.writeFileSync(path.join(dir, 'wave.json'), JSON.stringify({ token: 'demo', businessId: 'demo', businessName: 'Maple Street Home Repair' }));
process.env.CRM_DATA_DIR = dir;
process.env.CRM_NO_WORKER = '1';

const { db } = await import('../src/db.js');
const crm = await import('../src/crm.js');
const jobs = await import('../src/jobs.js');
const suppliers = await import('../src/suppliers.js');

const DAY = 86400000;
const iso = (days) => new Date(Date.now() + days * DAY).toISOString();
const ymd = (days) => iso(days).slice(0, 10);
let n = 0;
const person = (first_name, last_name, stage, tags, address) => {
  const { id } = crm.upsertContact({ first_name, last_name, phone: `55555501${String(10 + n)}`, email: `${first_name.toLowerCase()}@example.com`, address, tags });
  n++;
  db.prepare('UPDATE contacts SET stage = ? WHERE id = ?').run(stage, id);
  return id;
};
const doc = (kind, number, contact, status, total, due, sentDaysAgo, items) => db.prepare(`INSERT INTO wave_docs
  (id, kind, number, wave_customer_id, contact_id, customer_name, status, items, total, amount_due, amount_paid, doc_date, due_date, last_sent_at)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(`${kind}-${number}`, kind, String(number), `c${contact}`, contact, '', status, items, total, due, status === 'PAID' ? total : 0,
  ymd(-sentDaysAgo), ymd(14 - sentDaysAgo), iso(-sentDaysAgo));
const heard = (contact, kind, body, daysAgo, direction = 'in') => db.prepare(`INSERT INTO activity (contact_id, address, kind, direction, body, at, source, external_id)
  VALUES (?,?,?,?,?,?,'demo',?)`).run(contact, crm.getContact(contact).phone, kind, direction, body, iso(-daysAgo), `demo-${contact}-${daysAgo}`);

const ana = person('Ana', 'Rivera', 'quoted', ['customer'], '4 Oak Ave');
const ben = person('Ben', 'Cole', 'booked', ['customer'], '88 Pine Rd');
const cam = person('Cam', 'Nguyen', 'invoiced', ['customer'], '7 Birch Ln');
const dee = person('Dee', 'Walsh', 'paid', ['customer'], '19 Elm St');
const eli = person('Eli', 'Park', '', ['new-lead'], '');
doc('estimate', 104, ana, 'SENT', 1850, 0, 4, 'Replace back door and frame');
doc('estimate', 103, ben, 'ACCEPTED', 3200, 0, 8, 'Rebuild porch steps; Paint railing');
doc('invoice', 61, cam, 'VIEWED', 640, 640, 9, 'Repair drywall in hallway');
doc('invoice', 60, dee, 'PAID', 975, 0, 12, 'Install new storm door');
heard(eli, 'sms', 'Hi, do you fix fence gates? Ours won\'t latch.', 0.1);
heard(ana, 'email', 'Question about the estimate', 0.4);
heard(cam, 'sms', 'Got the invoice, thank you!', 2);
jobs.saveJob({ contact_id: ben, title: 'Porch steps', date: ymd(2), time: '8am', days: 2, estimate_id: 'estimate-103', price: 3200, materials: '10 deck boards\n2 gallons exterior paint' });
jobs.addNote({ contact_id: ben, body: 'Dog in the back yard. Use the side gate.', author: 'Sam' });
suppliers.saveSupplier({ company: 'Main Street Lumber', phone: '5555550190', carries: 'Lumber, Paint, Fasteners', delivers: true });

await import('../src/server.js');
console.log('Demo only: made-up customers, nothing is sent.');
