// Sends one text through Grasshopper directly. Dry-runs per sms.dryRun unless --send is given.
// Usage: npm run gh:test -- 5551234567 "Test message" [--send]
import { sendSms, close } from '../src/providers/grasshopper.js';
import { normalizePhone } from '../src/crm.js';

const args = process.argv.slice(2);
const send = args.includes('--send');
const [to, ...words] = args.filter((a) => a !== '--send');
if (!to || !words.length) {
  console.error('Usage: npm run gh:test -- <phone> "<message>" [--send]');
  process.exit(1);
}
try {
  const r = await sendSms(normalizePhone(to), words.join(' '), send ? { dryRun: false } : {});
  console.log(r.dryRun ? 'Dry run OK: message was typed but not sent.' : 'Sent and confirmed in the thread.');
} catch (e) {
  console.error('Failed:', e.message);
  process.exitCode = 1;
} finally {
  await new Promise((r) => setTimeout(r, 3000));
  await close();
  process.exit();
}
