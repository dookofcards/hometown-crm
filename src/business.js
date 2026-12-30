// The business's own details, as used in messages, emails and the dashboard.
import { loadConfig, loadWave } from './config.js';

export function business(cfg = loadConfig()) {
  const b = cfg.business;
  const name = b.name || loadWave()?.businessName || '';
  return { ...b, name, shortName: b.shortName || name };
}

/** Nothing goes to a customer until we can say who it's from. */
export function requireBusinessName() {
  if (!business().name) throw new Error('Add your business name in Settings first');
}

/** "it's Sam with Acme Lawn Care", or "this is Acme Lawn Care". */
export function intro(b = business()) {
  return b.ownerName ? `it's ${b.ownerName.split(/\s+/)[0]} with ${b.shortName}` : `this is ${b.shortName}`;
}

export function signature(b = business()) {
  return ['Best,', b.ownerName, b.name, b.phone].filter(Boolean).join('\n');
}

/** Fill-ins available in every message: {{business}}, {{owner}}, {{intro}}, {{signature}}, {{business_phone}}. */
export function businessVars(b = business()) {
  return { business: b.shortName, business_name: b.name, owner: b.ownerName, intro: intro(b), signature: signature(b), business_phone: b.phone };
}

/** Bottom of customer emails. US and Canadian law want a postal address and a way to opt out. */
export function emailFooter(cfg = loadConfig()) {
  const b = business(cfg);
  return cfg.email.footer || `${[b.name, b.address].filter(Boolean).join(' · ')}\nReply UNSUBSCRIBE to stop receiving these emails.`;
}

/** Terms printed on new estimates. */
export function estimateTerms(validDays, cfg = loadConfig()) {
  return cfg.estimates.terms.replaceAll('{{valid_days}}', String(validDays)).replaceAll('{{business}}', business(cfg).name);
}
