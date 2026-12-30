// Calibration helper: opens Grasshopper and, each time you press Enter, saves an
// accessibility snapshot plus a list of interactive elements to
// data/grasshopper-snapshots/. Use these to set grasshopper.selectors in data/config.json.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { getPage, close } from '../src/providers/grasshopper.js';
import { paths } from '../src/config.js';

fs.mkdirSync(paths.ghSnapshots, { recursive: true });
await getPage();

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
console.log(`Navigate Grasshopper to the screen you want captured, e.g.:
  1) the inbox   2) after clicking "new message"   3) after entering a number (don't send)
Press Enter to capture, or type q then Enter to quit.`);

for (let n = 1; ; n++) {
  const answer = await rl.question(`capture #${n}> `);
  if (answer.trim().toLowerCase() === 'q') break;
  const p = await getPage();
  const aria = await p.locator('body').ariaSnapshot();
  const elements = await p.evaluate(() =>
    [...document.querySelectorAll('button, a, input, textarea, select, [role], [contenteditable="true"], [data-testid], [data-test], [data-qa]')]
      .filter((el) => el.getClientRects().length)
      .map((el) => {
        const attrs = {};
        for (const a of ['id', 'name', 'type', 'role', 'placeholder', 'aria-label', 'title', 'data-testid', 'data-test', 'data-qa', 'contenteditable', 'class']) {
          const v = el.getAttribute(a);
          if (v) attrs[a] = v.slice(0, 120);
        }
        return { tag: el.tagName.toLowerCase(), text: (el.innerText || el.value || '').trim().slice(0, 60), ...attrs };
      }));
  const base = path.join(paths.ghSnapshots, `capture-${n}`);
  fs.writeFileSync(`${base}-aria.yml`, `# url: ${p.url()}\n${aria}`);
  fs.writeFileSync(`${base}-elements.json`, JSON.stringify(elements, null, 2));
  console.log(`saved ${base}-aria.yml and -elements.json (${elements.length} elements)`);
}
rl.close();
await close();
process.exit(0);
