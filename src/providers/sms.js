// Picks the texting service chosen in Settings. Grasshopper is loaded only when it's used.
import { loadConfig } from '../config.js';
import * as twilio from './twilio.js';
import { NotConnectedError } from './errors.js';

let grasshopper = null;
const gh = async () => (grasshopper ??= await import('./grasshopper.js'));

export async function sendSms(to, body) {
  const { provider } = loadConfig().sms;
  if (provider === 'twilio') return twilio.sendSms(to, body);
  if (provider === 'grasshopper') return (await gh()).sendSms(to, body);
  throw new NotConnectedError('Texting is not set up. Choose a service in Settings.');
}

/** Why new texts can't be read right now (null = they can). */
export async function syncProblem() {
  const cfg = loadConfig();
  if (cfg.sms.provider === 'grasshopper' && cfg.grasshopper.mode === 'desktop' && !(await (await gh()).isDebugPortOpen())) {
    return 'Grasshopper is not running with automation on. Close the CRM and start it again.';
  }
  return null;
}

export async function close() {
  await grasshopper?.close();
}
