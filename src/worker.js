// Background sender: pulls queued messages, enforces throttling, caps and quiet
// hours, and hands them to the texting service or the connected mailbox.
import { db, tx, kvGet, kvSet } from './db.js';
import { loadConfig, hourIn, dayStartUtc, loadWave, smsReady, emailReady } from './config.js';
import * as sms from './providers/sms.js';
import { NotLoggedInError, NotConnectedError } from './providers/errors.js';
import { sendEmail } from './providers/email.js';
import { syncSms } from './sync.js';
import { syncEmail } from './email-inbox.js';
import { syncWave } from './wave-sync.js';
import { runFollowUps } from './followups.js';

const nextAllowed = { sms: 0, email: 0 };
const busy = { sms: false, email: false };
const log = (...a) => console.log(new Date().toLocaleTimeString(), ...a);

function inQuietHours({ quietHours: { start, end }, timezone }) {
  const h = hourIn(timezone);
  return start > end ? h >= start || h < end : h >= start && h < end;
}

const sentToday = (channel, timezone) => db.prepare(`SELECT COUNT(*) n FROM messages WHERE channel = ? AND status = 'sent'
  AND sent_at >= ?`).get(channel, dayStartUtc(timezone)).n;

function claimNext(channel) {
  const msg = db.prepare(`
    SELECT m.* FROM messages m LEFT JOIN campaigns c ON c.id = m.campaign_id
    WHERE m.status = 'queued' AND m.channel = ? AND m.send_after <= datetime('now')
      AND (m.campaign_id IS NULL OR c.status = 'sending')
    ORDER BY m.campaign_id IS NOT NULL, m.id LIMIT 1`).get(channel);
  if (!msg) return null;
  // Re-check opt-out at send time in case it changed after queueing.
  if (msg.contact_id) {
    const c = db.prepare('SELECT sms_opt_out, email_opt_out FROM contacts WHERE id = ?').get(msg.contact_id);
    if (c?.[`${channel}_opt_out`]) {
      db.prepare(`UPDATE messages SET status = 'cancelled', error = 'recipient opted out' WHERE id = ?`).run(msg.id);
      return claimNext(channel);
    }
  }
  const claimed = db.prepare(`UPDATE messages SET status = 'sending', attempts = attempts + 1
                              WHERE id = ? AND status = 'queued'`).run(msg.id).changes;
  return claimed ? msg : null;
}

function finishCampaigns() {
  db.prepare(`UPDATE campaigns SET status = 'done' WHERE status = 'sending' AND NOT EXISTS (
    SELECT 1 FROM messages WHERE campaign_id = campaigns.id AND status IN ('queued','sending'))`).run();
}

async function tick(channel) {
  if (busy[channel] || Date.now() < nextAllowed[channel]) return;
  const cfg = loadConfig();
  if (!(channel === 'sms' ? smsReady(cfg) : emailReady())) return;
  const ch = cfg[channel];
  if (channel === 'sms' && inQuietHours(cfg)) return;
  if (sentToday(channel, cfg.timezone) >= ch.dailyCap) return;

  busy[channel] = true;
  let msg = null;
  let externalId = null;
  try {
    msg = claimNext(channel);
    if (!msg) return;
    log(`[${channel}] sending #${msg.id} to ${msg.to_addr}`);
    if (channel === 'sms') {
      const r = await sms.sendSms(msg.to_addr, msg.body);
      externalId = r.id ?? null;
      kvSet('worker.sms', { state: 'ok', at: Date.now() });
      if (r.dryRun) {
        // Dry run: nothing was sent, so put the message back and hold the channel.
        db.prepare(`UPDATE messages SET status = 'queued', attempts = attempts - 1, error = 'test mode: not sent' WHERE id = ?`).run(msg.id);
        kvSet('worker.sms', { state: 'dry_run', at: Date.now(), note: 'Test mode is on. Turn it off in Settings to send for real' });
        log(`[sms] test mode: #${msg.id} was not sent. Turn test mode off in Settings.`);
        nextAllowed.sms = Date.now() + 60_000;
        return;
      }
    } else {
      await sendEmail(msg.to_addr, msg.subject, msg.body);
      kvSet('worker.email', { state: 'ok', at: Date.now() });
    }
    db.prepare(`UPDATE messages SET status = 'sent', error = NULL, sent_at = datetime('now'), external_id = ? WHERE id = ?`).run(externalId, msg.id);
    log(`[${channel}] sent #${msg.id}`);
    const delay = ch.minDelaySec + Math.random() * (ch.maxDelaySec - ch.minDelaySec);
    nextAllowed[channel] = Date.now() + delay * 1000;
  } catch (e) {
    log(`[${channel}] error on #${msg?.id}: ${e.message}`);
    if (!msg) return;
    if (e instanceof NotLoggedInError || e instanceof NotConnectedError) {
      db.prepare(`UPDATE messages SET status = 'queued', attempts = attempts - 1, error = ? WHERE id = ?`).run(e.message, msg.id);
      const state = e instanceof NotLoggedInError ? 'needs_login' : 'not_connected';
      kvSet('worker.sms', { state, at: Date.now(), error: e.message });
      nextAllowed.sms = Date.now() + 120_000;
    } else if (e.noRetry || msg.attempts + 1 >= 3) {
      db.prepare(`UPDATE messages SET status = 'failed', error = ? WHERE id = ?`).run(e.message, msg.id);
      nextAllowed[channel] = Date.now() + 30_000;
    } else {
      db.prepare(`UPDATE messages SET status = 'queued', error = ?, send_after = datetime('now', '+5 minutes') WHERE id = ?`)
        .run(e.message, msg.id);
      nextAllowed[channel] = Date.now() + 30_000;
    }
    if (channel === 'email') kvSet('worker.email', { state: 'error', at: Date.now(), error: e.message });
  } finally {
    busy[channel] = false;
    finishCampaigns();
  }
}

let syncing = false;
let nextSync = 0;

async function syncTick() {
  const cfg = loadConfig();
  if (syncing || !cfg.sms.syncMinutes || Date.now() < nextSync || !smsReady(cfg)) return;
  syncing = true;
  nextSync = Date.now() + cfg.sms.syncMinutes * 60_000;
  try {
    const problem = await sms.syncProblem();
    if (problem) {
      kvSet('worker.sms_sync', { state: 'not_connected', at: Date.now(), error: problem });
      return;
    }
    const r = await syncSms();
    if (r.undelivered) log(`[sync] ${r.undelivered} text(s) were not delivered; see Sent in the dashboard`);
    if (r.items || r.newContacts.length || r.optOuts.length || r.consents?.length) {
      log(`[sync] ${r.items} new items, ${r.newContacts.length} new leads${r.optOuts.length ? `, opted out: ${r.optOuts.join(', ')}` : ''}${r.consents?.length ? `, said YES to offers: ${r.consents.join(', ')}` : ''}${r.flagged?.length ? `, possible opt-out to review: ${r.flagged.join(', ')}` : ''}`);
    }
  } catch (e) {
    log(`[sync] error: ${e.message}`);
    kvSet('worker.sms_sync', { state: 'error', at: Date.now(), error: e.message });
  } finally {
    syncing = false;
  }
}

let emailSyncing = false;
let nextEmailSync = 0;

async function emailSyncTick() {
  if (emailSyncing || Date.now() < nextEmailSync || !emailReady()) return;
  emailSyncing = true;
  nextEmailSync = Date.now() + 5 * 60_000;
  try {
    const r = await syncEmail();
    if (r?.logged || r?.unsubscribed.length) {
      log(`[email] ${r.logged} replies logged${r.unsubscribed.length ? `, unsubscribed: ${r.unsubscribed.join(', ')}` : ''}`);
    }
  } catch (e) {
    const detail = [e.message, e.responseText].filter(Boolean).join(': ');
    log(`[email] inbox check failed: ${detail}`);
    kvSet('worker.email_sync', { state: 'error', at: Date.now(), error: detail });
  } finally {
    emailSyncing = false;
  }
}

let waveSyncing = false;
let nextWaveSync = 0;

async function waveSyncTick() {
  if (waveSyncing || Date.now() < nextWaveSync || !loadWave()) return;
  waveSyncing = true;
  nextWaveSync = Date.now() + 15 * 60_000;
  try {
    const r = await syncWave();
    if (r?.created.length) log(`[wave] added ${r.created.length} new customers: ${r.created.join(', ')}`);
  } catch (e) {
    log(`[wave] sync failed: ${e.message}`);
    kvSet('worker.wave_sync', { state: 'error', at: Date.now(), error: e.message });
  } finally {
    waveSyncing = false;
  }
}

let nextFollowUps = 0;

const startedAt = Date.now();

function followUpTick() {
  if (Date.now() < nextFollowUps) return;
  // Only after texts, email and Wave have synced since startup, so replies, payments and
  // acceptances that came in while the CRM was off are known before anything is sent.
  const synced = (k) => { const v = kvGet(k); return v?.state === 'ok' && v.at > startedAt; };
  if ((smsReady() && !synced('worker.sms_sync')) || (emailReady() && !synced('worker.email_sync')) || !loadWave() || !synced('worker.wave_sync')) return;
  nextFollowUps = Date.now() + 60 * 60_000;
  try {
    const { queued } = runFollowUps();
    for (const f of queued) {
      log(f.error ? `[follow-up] ${f.kind} #${f.number} to ${f.customer}: ${f.error}` : `[follow-up] queued ${f.channel} follow-up ${f.step} for ${f.kind} #${f.number} to ${f.customer}`);
    }
  } catch (e) {
    log(`[follow-up] error: ${e.message}`);
  }
}

// Only one worker may ever run (two would send and
// sync twice). The owner refreshes this lock every tick; it goes stale after
// 15s, e.g. after a crash.
const LOCK_STALE_MS = 15000;

const isAlive = (pid) => {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
};

function claimLock() {
  return tx(() => {
    const owner = kvGet('worker.owner');
    // Held by another copy that is still running and recently active: back off.
    if (owner && owner.pid !== process.pid && Date.now() - owner.at < LOCK_STALE_MS && isAlive(owner.pid)) return false;
    kvSet('worker.owner', { pid: process.pid, at: Date.now() });
    return true;
  });
}

/** After an account is connected or changed: check everything on the next tick. */
export function syncSoon() {
  nextSync = nextEmailSync = nextWaveSync = 0;
  nextAllowed.sms = nextAllowed.email = 0;
}

export function startWorker() {
  if (!claimLock()) {
    const owner = kvGet('worker.owner');
    console.error(`\nAnother CRM copy (process ${owner.pid}) is already sending and syncing. `
      + 'This copy will not start. Close the extra window.');
    process.exit(1);
  }
  // A message left in 'sending' means we crashed mid-send; it may or may not have
  // gone out, so flag it rather than risk a double text. (Safe: we hold the lock.)
  const stuck = db.prepare(`UPDATE messages SET status = 'failed', error = 'interrupted mid-send; verify manually'
                            WHERE status = 'sending'`).run().changes;
  if (stuck) log(`flagged ${stuck} interrupted message(s) as failed`);
  kvSet('worker.email', { state: emailReady() ? 'ok' : 'not_configured', at: Date.now() });

  const timer = setInterval(() => {
    if (!claimLock()) {
      // Another copy took over (we were frozen past the stale window). Stop at once.
      clearInterval(timer);
      log('another CRM copy holds the sending lock; this copy stopped and is exiting');
      process.exit(1);
    }
    kvSet('worker.heartbeat', Date.now());
    tick('sms');
    tick('email');
    syncTick();
    emailSyncTick();
    waveSyncTick();
    // Hourly; only sends for kinds switched on in the dashboard's Auto follow-ups settings (off by default).
    followUpTick();
  }, 2000);
  log('worker started');
  return async () => {
    clearInterval(timer);
    // Release the lock so a restart can take over immediately.
    if (kvGet('worker.owner')?.pid === process.pid) kvSet('worker.owner', null);
    await sms.close();
  };
}
