// Sets (or changes) the shared password for the dashboard. Changing it
// signs everyone out. Also the way back in
// if it's forgotten. Usage: npm run set-password
import readline from 'node:readline';
import { setPassword } from '../src/auth.js';

function ask(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => rl.output.write(s.startsWith(question) ? s : '*');
    rl.question(question, (a) => { rl.close(); process.stdout.write('\n'); resolve(a); });
  });
}

const pw = await ask('New password (10+ characters): ');
const again = await ask('Type it again: ');
if (pw !== again) {
  console.error('They did not match. Nothing changed.');
  process.exit(1);
}
try {
  setPassword(pw);
  console.log('Saved. Everyone will need to sign in again.');
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
