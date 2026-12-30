// Saves a dated copy of the database to backups/ (keeps the newest 30).
// Runs automatically from the start scripts. Usage: npm run backup
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ROOT, paths, loadConfig } from '../src/config.js';

if (!fs.existsSync(paths.db)) process.exit(0); // first run: nothing to back up yet
const dir = path.join(ROOT, 'backups');
fs.mkdirSync(dir, { recursive: true });
// Business timezone in the name, e.g. crm-2026-10-21-22-59.sqlite
const stamp = new Date().toLocaleString('sv-SE', { timeZone: loadConfig().timezone }).slice(0, 16).replace(/[ :]/g, '-');
const file = path.join(dir, `crm-${stamp}.sqlite`);
const db = new DatabaseSync(paths.db);
db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
db.close();
const old = fs.readdirSync(dir).filter((f) => /^crm-.*\.sqlite$/.test(f)).sort().reverse().slice(30);
for (const f of old) fs.rmSync(path.join(dir, f));
console.log(`Backup saved: ${path.join('backups', path.basename(file))}`);
