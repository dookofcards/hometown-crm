// Jobs (scheduled work with scope, measurements and materials) and notes on a
// contact: the one place for what a customer wants, when, and what it takes.
import { db } from './db.js';
import { loadConfig } from './config.js';

const now = () => new Date().toISOString();
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Today's date (YYYY-MM-DD) in the business timezone. */
export const today = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: loadConfig().timezone });

function addDays(ymd, n) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ---------- notes ----------

export function addNote({ contact_id, job_id = null, body, author = '' }) {
  const text = String(body ?? '').trim();
  if (!text) throw new Error('Write something first');
  if (!db.prepare('SELECT 1 FROM contacts WHERE id = ?').get(contact_id)) throw new Error('Contact not found');
  if (job_id && !db.prepare('SELECT 1 FROM jobs WHERE id = ? AND contact_id = ?').get(job_id, contact_id)) throw new Error('That job belongs to someone else');
  const id = Number(db.prepare('INSERT INTO notes (contact_id, job_id, body, author) VALUES (?,?,?,?)')
    .run(contact_id, job_id || null, text, String(author).trim().slice(0, 40)).lastInsertRowid);
  return getNote(id);
}

export const getNote = (id) => db.prepare('SELECT * FROM notes WHERE id = ?').get(id) ?? null;

export function updateNote(id, { body, pinned, job_id }) {
  const n = getNote(id);
  if (!n) throw new Error('Note not found');
  if (body !== undefined && !String(body).trim()) throw new Error('A note can\'t be empty (delete it instead)');
  db.prepare('UPDATE notes SET body = ?, pinned = ?, job_id = ?, updated_at = ? WHERE id = ?').run(
    body !== undefined ? String(body).trim() : n.body,
    pinned !== undefined ? (pinned ? 1 : 0) : n.pinned,
    job_id !== undefined ? (job_id || null) : n.job_id,
    body !== undefined ? now() : n.updated_at, id);
  return getNote(id);
}

export const deleteNote = (id) => ({ deleted: db.prepare('DELETE FROM notes WHERE id = ?').run(id).changes > 0 });

/** A contact's notes: pinned first, then newest first. */
export const listNotes = (contactId) => db.prepare(`SELECT n.*, j.title job_title, j.date job_date FROM notes n LEFT JOIN jobs j ON j.id = n.job_id
  WHERE n.contact_id = ? ORDER BY n.pinned DESC, n.created_at DESC`).all(contactId);

// ---------- jobs ----------

const JOB_FIELDS = ['title', 'time', 'address', 'scope', 'measurements', 'materials'];

const jobSelect = `SELECT j.*, trim(c.first_name || ' ' || c.last_name) contact_name, c.company, c.phone, c.address contact_address,
    d.number estimate_number, d.status estimate_status, d.total estimate_total,
    (SELECT COUNT(*) FROM notes n WHERE n.job_id = j.id) note_count
  FROM jobs j JOIN contacts c ON c.id = j.contact_id LEFT JOIN wave_docs d ON d.id = j.estimate_id`;

export function getJob(id) {
  const j = db.prepare(`${jobSelect} WHERE j.id = ?`).get(id);
  if (!j) return null;
  return { ...j, notes: db.prepare('SELECT * FROM notes WHERE job_id = ? ORDER BY created_at DESC').all(id) };
}

/** Create or update a job. Dates are YYYY-MM-DD (or empty = not scheduled yet). */
export function saveJob(input) {
  const existing = input.id ? db.prepare('SELECT * FROM jobs WHERE id = ?').get(input.id) : null;
  if (input.id && !existing) throw new Error('Job not found');
  const contactId = Number(input.contact_id ?? existing?.contact_id);
  const contact = db.prepare('SELECT * FROM contacts WHERE id = ?').get(contactId);
  if (!contact) throw new Error('Pick a customer for this job');

  const f = {};
  for (const k of JOB_FIELDS) if (input[k] !== undefined) f[k] = String(input[k] ?? '').trim();
  if (input.date !== undefined) {
    const d = String(input.date ?? '').trim();
    if (d && !DATE_RE.test(d)) throw new Error('Date must look like 2026-11-14');
    f.date = d || null;
  }
  if (input.days !== undefined) f.days = Math.max(1, Math.min(60, Number(input.days) || 1));
  if (input.price !== undefined) f.price = input.price === '' || input.price == null ? null : Number(input.price);
  if (input.estimate_id !== undefined) f.estimate_id = input.estimate_id || null;
  if (input.status !== undefined) {
    if (!['open', 'done', 'cancelled'].includes(input.status)) throw new Error('Status must be open, done or cancelled');
    f.status = input.status;
    f.done_at = input.status === 'done' ? (existing?.done_at ?? now()) : null;
  }

  if (existing) {
    const keys = Object.keys(f);
    if (keys.length) db.prepare(`UPDATE jobs SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...keys.map((k) => f[k]), now(), existing.id);
    return getJob(existing.id);
  }
  if (!f.title) f.title = 'Job';
  if (!f.address) f.address = contact.address ?? '';
  const keys = ['contact_id', ...Object.keys(f)];
  const id = Number(db.prepare(`INSERT INTO jobs (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(contactId, ...Object.values(f)).lastInsertRowid);
  return getJob(id);
}

export const deleteJob = (id) => ({ deleted: db.prepare('DELETE FROM jobs WHERE id = ?').run(id).changes > 0 });

/** A ready-to-save job built from a Wave estimate (scope from its line items). */
export function jobDraftFromEstimate(docId) {
  const d = db.prepare('SELECT * FROM wave_docs WHERE id = ?').get(docId);
  if (!d || d.kind !== 'estimate') throw new Error('Unknown estimate');
  if (!d.contact_id) throw new Error('This estimate isn\'t linked to a contact yet');
  const c = db.prepare('SELECT * FROM contacts WHERE id = ?').get(d.contact_id);
  const lines = d.items.split(/;\s*/).map((s) => s.trim()).filter(Boolean);
  const subhead = d.subhead.replace(/^option\s*\d+\s*[:\-–]\s*/i, '');
  const first = (lines[0] ?? '').split('.')[0];
  return {
    contact_id: d.contact_id, estimate_id: d.id,
    title: subhead || (first.length > 60 ? `${first.slice(0, 57)}…` : first) || `Estimate #${d.number}`,
    scope: lines.map((l) => `- ${l}`).join('\n'), price: d.total, address: c?.address ?? '',
  };
}

export function listJobs({ contact_id, status, from, to, estimate_ids } = {}) {
  const where = [], params = [];
  if (contact_id) { where.push('j.contact_id = ?'); params.push(contact_id); }
  if (status && status !== 'all') { where.push('j.status = ?'); params.push(status); }
  if (from) { where.push('j.date >= ?'); params.push(from); }
  if (to) { where.push('j.date <= ?'); params.push(to); }
  if (estimate_ids) { where.push(`j.estimate_id IN (${estimate_ids.map(() => '?').join(',') || 'NULL'})`); params.push(...estimate_ids); }
  return db.prepare(`${jobSelect} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY j.date IS NULL, j.date, j.time, j.id`).all(...params);
}

/**
 * The schedule: open jobs grouped into overdue / this week / next week / later /
 * not scheduled, plus recently finished ones. Weeks run Monday–Sunday.
 */
export function schedule({ doneDays = 14 } = {}) {
  const t = today();
  const dow = (new Date(`${t}T12:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
  const weekEnd = addDays(t, 6 - dow), nextEnd = addDays(weekEnd, 7);
  const open = listJobs({ status: 'open' });
  // A multi-day job that started earlier but is still running isn't overdue.
  const endOf = (j) => addDays(j.date, (j.days || 1) - 1);
  return {
    today: t, week_end: weekEnd, next_week_end: nextEnd,
    overdue: open.filter((j) => j.date && endOf(j) < t),
    this_week: open.filter((j) => j.date && endOf(j) >= t && j.date <= weekEnd),
    next_week: open.filter((j) => j.date && j.date > weekEnd && j.date <= nextEnd),
    later: open.filter((j) => j.date && j.date > nextEnd),
    unscheduled: open.filter((j) => !j.date),
    done: listJobs({ status: 'done' }).filter((j) => (j.done_at ?? '') >= addDays(t, -doneDays)).reverse(),
  };
}

/** Open jobs from today through the next `days` days (and any overdue). */
export function upcoming({ days = 7 } = {}) {
  const s = schedule();
  const end = addDays(s.today, days);
  return [...s.overdue, ...[...s.this_week, ...s.next_week, ...s.later].filter((j) => j.date <= end)];
}
