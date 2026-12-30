// Reads the connected inbox (IMAP, same login as sending): logs replies from
// contacts as activity and opts out anyone who asks to unsubscribe.
import { simpleParser } from 'mailparser';
import { db, kvGet, kvSet } from './db.js';
import { setOptOut } from './crm.js';
import { loadEmail } from './config.js';
import { imap } from './providers/email.js';

// Opt-out phrases anywhere in the subject or in the new (unquoted) part of a reply;
// a bare "stop" only counts as the first word.
const UNSUB_SUBJECT = /\b(unsubscribe|remove me|opt[ -]?out)\b/i;
const UNSUB_BODY = /\bunsubscribe\b|\bremove me\b|\bopt (me )?out\b|\btake me off\b|^\s*stop\b/i;

/** Strips quoted history so only the new part of a reply is checked and stored. */
export function replyText(text = '') {
  const lines = [];
  for (const line of text.replace(/\r/g, '').split('\n')) {
    if (/^>/.test(line) || /^On .+wrote:\s*$/.test(line) || /^-{2,}\s*Original Message/i.test(line)
      || /^_{5,}/.test(line) || /^From: .+/.test(line)) break;
    lines.push(line);
  }
  // Our own footer ("Reply UNSUBSCRIBE to stop receiving these emails.") may be quoted inline.
  return lines.join('\n').replace(/Reply UNSUBSCRIBE to stop receiving these emails\.?/gi, '').trim();
}

export function wantsUnsubscribe(subject = '', text = '') {
  return UNSUB_SUBJECT.test(subject) || UNSUB_BODY.test(replyText(text));
}

export async function syncEmail() {
  const account = loadEmail();
  if (!account) return null;
  const client = imap(account);
  // Without this a dropped connection would crash the whole CRM.
  client.on('error', () => {});
  const report = { at: Date.now(), checked: 0, logged: 0, unsubscribed: [] };
  // First run looks back 30 days; later runs continue from the last UID seen.
  await client.connect();
  const lock = await client.getMailboxLock('INBOX');
  try {
    // UIDs only mean something within one mailbox, so a new account starts over.
    const mailbox = `${account.user}/${client.mailbox.uidValidity}`;
    const cursor = kvGet('email.sync.cursor');
    const lastUid = cursor?.mailbox === mailbox ? cursor.uid : 0;
    const range = lastUid ? `${lastUid + 1}:*` : null;
    const query = range ? { uid: range } : { since: new Date(Date.now() - 30 * 86400000) };
    let maxUid = lastUid;
    for await (const msg of client.fetch(query, { uid: true, source: true, envelope: true }, { uid: true })) {
      if (msg.uid <= lastUid) continue; // "N:*" always returns the newest message
      maxUid = Math.max(maxUid, msg.uid);
      report.checked++;
      const from = msg.envelope?.from?.[0]?.address?.toLowerCase();
      if (!from || from === account.user.toLowerCase()) continue;
      const contact = db.prepare('SELECT id FROM contacts WHERE email = ?').get(from);
      if (!contact) continue; // only track mail from people in the CRM

      const parsed = await simpleParser(msg.source);
      const subject = parsed.subject ?? '';
      const text = replyText(parsed.text ?? '');
      const r = db.prepare(`INSERT OR IGNORE INTO activity (contact_id, address, kind, direction, body, detail, at, source, external_id)
                            VALUES (?,?,?,?,?,?,?,?,?)`)
        .run(contact.id, from, 'email', 'in', subject, text.slice(0, 20000),
          (parsed.date ?? new Date()).toISOString(), 'email', `email:${parsed.messageId ?? msg.uid}`);
      if (r.changes) report.logged++;
      if (r.changes && wantsUnsubscribe(subject, parsed.text ?? '')) {
        setOptOut(from, 'email', true, { source: 'asked to unsubscribe by email', evidence: `${subject}\n${text.slice(0, 500)}` });
        report.unsubscribed.push(from);
      }
    }
    kvSet('email.sync.cursor', { mailbox, uid: maxUid });
  } finally {
    lock.release();
    await client.logout().catch(() => {});
  }
  kvSet('worker.email_sync', { state: 'ok', ...report });
  return report;
}
