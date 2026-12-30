// Runs the tests against a throwaway data folder with made-up settings.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-test-'));
const write = (f, data) => fs.writeFileSync(path.join(dir, f), JSON.stringify(data));
write('config.json', { timezone: 'America/New_York', sms: { provider: 'twilio' },
  business: { name: 'Acme Home Services', shortName: 'Acme', ownerName: 'Sam', phone: '(555) 555-0100', address: '1 Main St, Springfield, OH 45501', region: 'OH' } });
write('email.json', { user: 'owner@example.com', password: 'x', smtpHost: 'localhost', smtpPort: 465, imapHost: 'localhost', imapPort: 993 });
write('twilio.json', { accountSid: 'AC00000000000000000000000000000000', authToken: 'x', from: '+15555550100' });
const files = fs.readdirSync(path.join(root, 'test')).filter((f) => f.endsWith('.test.js')).map((f) => `test/${f}`);
const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--test', ...files], {
  cwd: root, stdio: 'inherit', env: { ...process.env, CRM_DATA_DIR: dir },
});
fs.rmSync(dir, { recursive: true, force: true });
process.exit(r.status ?? 1);
