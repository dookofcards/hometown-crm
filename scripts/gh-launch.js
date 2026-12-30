// Starts the Grasshopper desktop app with automation (remote debugging on
// 127.0.0.1) enabled, restarting it if it's already running without it.
// With --if-used it does nothing unless Grasshopper is the chosen texting service.
import readline from 'node:readline/promises';
import { isDebugPortOpen, isAppRunning, quitApp, launchApp } from '../src/providers/grasshopper.js';
import { loadConfig } from '../src/config.js';

if (process.argv.includes('--if-used') && loadConfig().sms.provider !== 'grasshopper') process.exit(0);

if (await isDebugPortOpen()) {
  console.log('Grasshopper is already running with automation enabled.');
  process.exit(0);
}
if (isAppRunning()) {
  const force = process.argv.includes('--yes');
  if (!force) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const a = await rl.question('Grasshopper is running without automation. Restart it now? Any active call will drop. [y/N] ');
    rl.close();
    if (!/^y/i.test(a)) process.exit(1);
  }
  quitApp();
  await new Promise((r) => setTimeout(r, 2000));
}
await launchApp();
console.log('Grasshopper is running with automation enabled.');
process.exit(0);
