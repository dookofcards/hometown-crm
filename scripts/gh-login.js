// Opens the dedicated Grasshopper browser profile so you can log in once.
// The session is saved in data/grasshopper-profile. Stop `npm start` first.
import { openContext } from '../src/providers/grasshopper.js';
import { loadConfig } from '../src/config.js';

const context = await openContext({ headless: false });
const page = context.pages()[0] ?? (await context.newPage());
await page.goto(loadConfig().grasshopper.url);
console.log('Log in to Grasshopper in the browser window (tick "remember me" if offered).');
console.log('When you can see your inbox, close the browser window to save the session.');
await new Promise((resolve) => context.on('close', resolve));
console.log('Saved.');
