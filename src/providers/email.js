// Sends mail through the business's own mailbox over SMTP. The login is stored in data/email.json.
import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { loadEmail } from '../config.js';
import { business } from '../business.js';

// Services that allow an "app password". Others can enter their servers by hand.
export const PRESETS = {
  gmail: { smtpHost: 'smtp.gmail.com', smtpPort: 465, imapHost: 'imap.gmail.com', imapPort: 993 },
  yahoo: { smtpHost: 'smtp.mail.yahoo.com', smtpPort: 465, imapHost: 'imap.mail.yahoo.com', imapPort: 993 },
  icloud: { smtpHost: 'smtp.mail.me.com', smtpPort: 587, imapHost: 'imap.mail.me.com', imapPort: 993 },
};

const smtp = (a) => nodemailer.createTransport({
  host: a.smtpHost, port: a.smtpPort, secure: a.smtpPort === 465, requireTLS: a.smtpPort !== 465,
  auth: { user: a.user, pass: a.password },
});

export const imap = (a) => new ImapFlow({
  host: a.imapHost, port: a.imapPort, secure: a.imapPort === 993, ...(a.imapPort === 993 ? {} : { doSTARTTLS: true }),
  auth: { user: a.user, pass: a.password }, logger: false,
});

/** Checks both logins (sending and reading). Throws a readable error if either is refused. */
export async function verifyEmail(account) {
  const transport = smtp(account);
  try { await transport.verify(); } catch (e) { throw new Error(`Could not sign in to send mail: ${e.message}`); } finally { transport.close(); }
  const client = imap(account);
  client.on('error', () => {});
  try {
    await client.connect();
    await client.logout();
  } catch (e) {
    throw new Error(`Sending works, but could not sign in to read replies: ${e.responseText || e.message}`);
  }
}

let cached = null; // { key, transport }

export async function sendEmail(to, subject, body) {
  const account = loadEmail();
  if (!account) throw new Error('Email is not connected. Connect it in Settings.');
  const key = JSON.stringify(account);
  if (cached?.key !== key) cached = { key, transport: smtp(account) };
  const name = business().name;
  const info = await cached.transport.sendMail({
    from: name ? { name, address: account.user } : account.user,
    to, subject, text: body,
    headers: { 'List-Unsubscribe': `<mailto:${account.user}?subject=unsubscribe>` },
  });
  return { id: info.messageId };
}
