import { DatabaseSync } from 'node:sqlite';
import { paths } from './config.js';

export const db = new DatabaseSync(paths.db);

db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

// One transaction, so the dashboard and Claude's connection can both start on a new database.
db.exec('BEGIN IMMEDIATE');
db.exec(`
  CREATE TABLE IF NOT EXISTS contacts (
    id            INTEGER PRIMARY KEY,
    first_name    TEXT NOT NULL DEFAULT '',
    last_name     TEXT NOT NULL DEFAULT '',
    phone         TEXT UNIQUE,
    email         TEXT UNIQUE COLLATE NOCASE,
    sms_consent   INTEGER NOT NULL DEFAULT 0,
    email_consent INTEGER NOT NULL DEFAULT 0,
    sms_opt_out   INTEGER NOT NULL DEFAULT 0,
    email_opt_out INTEGER NOT NULL DEFAULT 0,
    notes         TEXT NOT NULL DEFAULT '',
    created_at    TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS contact_tags (
    contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    tag        TEXT NOT NULL COLLATE NOCASE,
    PRIMARY KEY (contact_id, tag)
  );

  CREATE TABLE IF NOT EXISTS campaigns (
    id          INTEGER PRIMARY KEY,
    name        TEXT NOT NULL,
    channel     TEXT NOT NULL CHECK (channel IN ('sms','email')),
    subject     TEXT NOT NULL DEFAULT '',
    body        TEXT NOT NULL,
    tags        TEXT NOT NULL DEFAULT '[]',
    tag_match   TEXT NOT NULL DEFAULT 'any' CHECK (tag_match IN ('any','all')),
    status      TEXT NOT NULL DEFAULT 'draft'
                CHECK (status IN ('draft','sending','paused','done','cancelled')),
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    launched_at TEXT
  );

  CREATE TABLE IF NOT EXISTS messages (
    id          INTEGER PRIMARY KEY,
    campaign_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL,
    contact_id  INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
    channel     TEXT NOT NULL CHECK (channel IN ('sms','email')),
    to_addr     TEXT NOT NULL,
    subject     TEXT NOT NULL DEFAULT '',
    body        TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'queued'
                CHECK (status IN ('queued','sending','sent','failed','skipped','cancelled')),
    error       TEXT,
    attempts    INTEGER NOT NULL DEFAULT 0,
    send_after  TEXT NOT NULL DEFAULT (datetime('now')),
    sent_at     TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (campaign_id, contact_id)
  );
  CREATE INDEX IF NOT EXISTS messages_queue ON messages(status, channel, send_after);

  -- Everything that happened with a contact outside CRM campaigns: texts,
  -- calls, voicemails and email replies.
  CREATE TABLE IF NOT EXISTS activity (
    id          INTEGER PRIMARY KEY,
    contact_id  INTEGER REFERENCES contacts(id) ON DELETE CASCADE,
    address     TEXT NOT NULL,
    kind        TEXT NOT NULL CHECK (kind IN ('sms','mms','call','voicemail','email')),
    direction   TEXT NOT NULL CHECK (direction IN ('in','out')),
    body        TEXT NOT NULL DEFAULT '',
    detail      TEXT NOT NULL DEFAULT '',
    at          TEXT NOT NULL,
    source      TEXT NOT NULL,
    external_id TEXT UNIQUE
  );
  CREATE INDEX IF NOT EXISTS activity_contact ON activity(contact_id, at);
  CREATE INDEX IF NOT EXISTS activity_at ON activity(at);

  -- Estimates and invoices mirrored from Wave (read-only copy).
  CREATE TABLE IF NOT EXISTS wave_docs (
    id               TEXT PRIMARY KEY,
    kind             TEXT NOT NULL CHECK (kind IN ('estimate','invoice')),
    number           TEXT NOT NULL DEFAULT '',
    wave_customer_id TEXT,
    contact_id       INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
    customer_name    TEXT NOT NULL DEFAULT '',
    status           TEXT NOT NULL,
    title            TEXT NOT NULL DEFAULT '',
    items            TEXT NOT NULL DEFAULT '',
    total            REAL NOT NULL DEFAULT 0,
    amount_due       REAL NOT NULL DEFAULT 0,
    amount_paid      REAL NOT NULL DEFAULT 0,
    doc_date         TEXT,
    due_date         TEXT,
    last_sent_at     TEXT,
    last_viewed_at   TEXT,
    view_url         TEXT,
    modified_at      TEXT,
    synced_at        TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS wave_docs_contact ON wave_docs(contact_id, doc_date);

  -- Automatic follow-ups sent on open Wave quotes.
  CREATE TABLE IF NOT EXISTS followups (
    id          INTEGER PRIMARY KEY,
    estimate_id TEXT NOT NULL,
    contact_id  INTEGER REFERENCES contacts(id) ON DELETE CASCADE,
    message_id  INTEGER REFERENCES messages(id) ON DELETE SET NULL,
    channel     TEXT NOT NULL,
    at          TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS kv (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

// Columns added after the first release.
const contactCols = db.prepare('PRAGMA table_info(contacts)').all().map((c) => c.name);
if (!contactCols.includes('address')) db.exec("ALTER TABLE contacts ADD COLUMN address TEXT NOT NULL DEFAULT ''");
if (!contactCols.includes('company')) db.exec("ALTER TABLE contacts ADD COLUMN company TEXT NOT NULL DEFAULT ''");
if (!contactCols.includes('wave_customer_id')) db.exec('ALTER TABLE contacts ADD COLUMN wave_customer_id TEXT');
// Pipeline stage derived from Wave: quoted | booked | invoiced | paid | expired ('' = none yet).
if (!contactCols.includes('stage')) db.exec("ALTER TABLE contacts ADD COLUMN stage TEXT NOT NULL DEFAULT ''");
// Proof of marketing consent: when and how the person agreed (see consent_log for the full history).
for (const ch of ['sms', 'email']) {
  if (!contactCols.includes(`${ch}_consent_at`)) db.exec(`ALTER TABLE contacts ADD COLUMN ${ch}_consent_at TEXT`);
  if (!contactCols.includes(`${ch}_consent_source`)) {
    db.exec(`ALTER TABLE contacts ADD COLUMN ${ch}_consent_source TEXT NOT NULL DEFAULT ''`);
    db.exec(`UPDATE contacts SET ${ch}_consent_source = 'ticked before proof was tracked: confirm how they agreed' WHERE ${ch}_consent = 1`);
  }
}
// Every consent granted or withdrawn and every opt-out, with the evidence (e.g. the YES reply). Never edited.
db.exec(`CREATE TABLE IF NOT EXISTS consent_log (
  id         INTEGER PRIMARY KEY,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  address    TEXT NOT NULL DEFAULT '',
  channel    TEXT NOT NULL,
  action     TEXT NOT NULL,              -- granted | withdrawn | opted_out | opted_in
  source     TEXT NOT NULL DEFAULT '',
  evidence   TEXT NOT NULL DEFAULT '',
  at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
)`);
// Jobs (scheduled work) and notes (call notes, measurements, anything) on a contact.
db.exec(`
  CREATE TABLE IF NOT EXISTS jobs (
    id           INTEGER PRIMARY KEY,
    contact_id   INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    title        TEXT NOT NULL DEFAULT '',
    status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','cancelled')),
    date         TEXT,                        -- YYYY-MM-DD in the business timezone; NULL = not scheduled yet
    time         TEXT NOT NULL DEFAULT '',    -- free text, e.g. "8am" or "morning"
    days         INTEGER NOT NULL DEFAULT 1,
    address      TEXT NOT NULL DEFAULT '',
    scope        TEXT NOT NULL DEFAULT '',
    measurements TEXT NOT NULL DEFAULT '',
    materials    TEXT NOT NULL DEFAULT '',
    price        REAL,
    estimate_id  TEXT,                        -- wave_docs.id it came from
    created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    done_at      TEXT
  );
  CREATE INDEX IF NOT EXISTS jobs_date ON jobs(status, date);
  CREATE INDEX IF NOT EXISTS jobs_contact ON jobs(contact_id);

  CREATE TABLE IF NOT EXISTS notes (
    id         INTEGER PRIMARY KEY,
    contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    job_id     INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
    body       TEXT NOT NULL,
    author     TEXT NOT NULL DEFAULT '',
    pinned     INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT
  );
  CREATE INDEX IF NOT EXISTS notes_contact ON notes(contact_id, created_at);

  -- Suppliers are contacts tagged 'supplier'; this holds what they carry and how to reach them.
  CREATE TABLE IF NOT EXISTS suppliers (
    contact_id INTEGER PRIMARY KEY REFERENCES contacts(id) ON DELETE CASCADE,
    carries    TEXT NOT NULL DEFAULT '',    -- comma-separated list
    account_no TEXT NOT NULL DEFAULT '',
    hours      TEXT NOT NULL DEFAULT '',
    website    TEXT NOT NULL DEFAULT '',
    delivers   INTEGER NOT NULL DEFAULT 0,
    prefers    TEXT NOT NULL DEFAULT 'sms' CHECK (prefers IN ('sms','email','call')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
`);
const docCols = db.prepare('PRAGMA table_info(wave_docs)').all().map((c) => c.name);
if (!docCols.includes('subhead')) db.exec("ALTER TABLE wave_docs ADD COLUMN subhead TEXT NOT NULL DEFAULT ''");
const campaignCols = db.prepare('PRAGMA table_info(campaigns)').all().map((c) => c.name);
// 'service' = about work a customer booked (no marketing consent needed); 'marketing' otherwise.
if (!campaignCols.includes('purpose')) db.exec("ALTER TABLE campaigns ADD COLUMN purpose TEXT NOT NULL DEFAULT 'marketing'");
// Hand-picked recipients (JSON array of contact ids); empty = use tags.
if (!campaignCols.includes('contact_ids')) db.exec("ALTER TABLE campaigns ADD COLUMN contact_ids TEXT NOT NULL DEFAULT '[]'");

const messageCols = db.prepare('PRAGMA table_info(messages)').all().map((c) => c.name);
// The texting service's own id, so a later "not delivered" can be matched to the message.
if (!messageCols.includes('external_id')) db.exec('ALTER TABLE messages ADD COLUMN external_id TEXT');
db.exec('COMMIT');

let txDepth = 0;

/** Runs fn in a transaction; nested calls become savepoints. */
export function tx(fn) {
  const sp = `sp${txDepth}`;
  db.exec(txDepth ? `SAVEPOINT ${sp}` : 'BEGIN IMMEDIATE');
  txDepth++;
  try {
    const out = fn();
    txDepth--;
    db.exec(txDepth ? `RELEASE ${sp}` : 'COMMIT');
    return out;
  } catch (e) {
    txDepth--;
    db.exec(txDepth ? `ROLLBACK TO ${sp}; RELEASE ${sp}` : 'ROLLBACK');
    throw e;
  }
}

export function kvGet(key, fallback = null) {
  const row = db.prepare('SELECT value FROM kv WHERE key = ?').get(key);
  return row ? JSON.parse(row.value) : fallback;
}

export function kvSet(key, value) {
  db.prepare('INSERT INTO kv(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value));
}
