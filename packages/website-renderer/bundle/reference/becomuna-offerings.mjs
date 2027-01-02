/** Becomuna public offering binding.
 *
 * Translates the Becomuna `listPublicWebsiteOfferings` response into reference
 * content items that carry a governed offer (facts and one action). Pure and deterministic: no requests,
 * persistence or authorization. Becomuna owns the data, the disclosure rule
 * and every purchase or registration; a website only links to the Becomuna
 * application route the contract names. Becomuna also decides how a visitor
 * gets in (`entry.step`); the binding only chooses the matching governed
 * action. A program nobody can enter today stays listed with its state and a
 * details link. Listing is not availability, eligibility or enrollment, so no
 * binding claims seats or success.
 */

export const PUBLIC_OFFERINGS_CONTRACT = Object.freeze({
  version: 2,
  operationId: 'listPublicWebsiteOfferings',
  method: 'GET',
  path: '/api/v1/public/websites/{hostname}/offerings',
  itemKind: 'program',
  maxItems: 48,
});

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const actionPath = /^\/discover\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const decimal = /^(\d{1,18})(?:\.(\d{1,6}))?$/;
const currency = /^[A-Z]{3}$/;
/** Becomuna entry step -> governed offer action. */
const entryActions = Object.freeze({
  register: 'register',
  join_waitlist: 'waitlist',
  purchase: 'purchase',
  apply: 'apply',
  ask_for_place: 'request',
  wait_until_open: 'details',
  wait_for_class: 'details',
  closed: 'details',
});
const policies = new Set(['open', 'admission', 'approval', null]);

const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value, max) => typeof value === 'string' && value.trim() !== '' && value.length <= max;
const instantOrNull = (value) => value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)));

/** Only an HTTPS origin without path, query, fragment or credentials. */
export function applicationOrigin(value) {
  let url;
  try { url = new URL(value); } catch { throw Error('Becomuna application origin must be an absolute URL'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) {
    throw Error('Becomuna application origin must be a bare HTTPS origin');
  }
  return url.origin;
}

/** Exact display of a decimal amount; never converts money through floating point. */
export function priceLabel(amount, code) {
  if (typeof amount !== 'string' || typeof code !== 'string') return undefined;
  const match = decimal.exec(amount);
  if (!match || !currency.test(code)) return undefined;
  const whole = match[1].replace(/^0+(?=\d)/, '');
  const fraction = (match[2] ?? '').replace(/0+$/, '');
  if (/^0$/.test(whole) && fraction === '') return 'Free';
  const shown = fraction.length <= 2 ? fraction.padEnd(2, '0') : fraction;
  return `${code} ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${shown}`;
}

function offeringPrices(prices) {
  if (!Array.isArray(prices)) return undefined;
  const labels = [];
  for (const price of prices) {
    if (!record(price) || !instantOrNull(price.validTo)) return undefined;
    const label = priceLabel(price.amount, price.currency);
    if (!label) return undefined;
    // Compare exact scaled decimals only within one currency. The response
    // order is not a pricing contract, and currencies have no common scale.
    const [, whole, fraction = ''] = decimal.exec(price.amount);
    const units = BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, '0'));
    labels.push({ label, units, currency: price.currency });
  }
  return labels;
}

function offering(value) {
  if (!record(value)) return undefined;
  const { deploymentId, title, description, creditEligible, startsAt, endsAt, registrationClosesAt, action, entry } = value;
  if (typeof deploymentId !== 'string' || !uuid.test(deploymentId)) return undefined;
  if (!text(title, 200) || typeof description !== 'string' || description.length > 4000) return undefined;
  if (typeof creditEligible !== 'boolean' || ![startsAt, endsAt, registrationClosesAt].every(instantOrNull)) return undefined;
  if (!record(action) || typeof action.path !== 'string') return undefined;
  if (!actionPath.test(action.path) || action.path !== '/discover/' + deploymentId) return undefined;
  // An unknown step or policy is omitted, never guessed: a wrong action misleads.
  if (!record(entry) || typeof entry.step !== 'string' || !Object.hasOwn(entryActions, entry.step)) return undefined;
  if (!policies.has(entry.policy) || !instantOrNull(entry.opensAt)) return undefined;
  const prices = offeringPrices(value.prices);
  if (!prices) return undefined;
  if (entry.step === 'purchase' && !prices.length) return undefined;
  return { deploymentId, title: title.trim(), description: description.trim(), creditEligible, startsAt, endsAt, registrationClosesAt, prices, action, entry };
}

function dateLabel(value, timeZone) {
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone }).format(new Date(value));
}

/** What a program calls the way in, so an application is never shown as registration. */
function entryNoun({ policy, step }) {
  if (policy === 'approval' || step === 'ask_for_place') return 'Requests';
  return policy === 'admission' || step === 'apply' ? 'Applications' : 'Registration';
}

/** When the way in closes, or why nobody can enter today. */
function entryFact(value, timeZone) {
  const noun = entryNoun(value.entry);
  const plural = noun !== 'Registration';
  switch (value.entry.step) {
    case 'closed':
      return { label: noun, value: 'Closed' };
    case 'wait_for_class':
      return { label: noun, value: 'Not open yet' };
    case 'wait_until_open':
      return value.entry.opensAt
        ? { label: noun + (plural ? ' open' : ' opens'), value: dateLabel(value.entry.opensAt, timeZone) }
        : { label: noun, value: 'Not open yet' };
    default:
      return value.registrationClosesAt
        ? { label: noun + (plural ? ' close' : ' closes'), value: dateLabel(value.registrationClosesAt, timeZone) }
        : null;
  }
}

function offerFacts(value, timeZone) {
  const facts = [];
  if (value.prices.length) {
    const currencies = new Set(value.prices.map(price => price.currency));
    if (currencies.size > 1) {
      facts.push({ label: 'Price', value: 'See pricing options by currency' });
    } else {
      const minimum = value.prices.reduce((min, price) => price.units < min.units ? price : min);
      const varies = value.prices.some(price => price.units !== minimum.units);
      facts.push({
        label: 'Price',
        value: varies && minimum.units === 0n ? 'Free option available' : (varies ? 'From ' : '') + minimum.label,
      });
    }
  }
  if (value.startsAt) facts.push({ label: 'Starts', value: dateLabel(value.startsAt, timeZone) });
  const entry = entryFact(value, timeZone);
  if (entry) facts.push(entry);
  if (value.creditEligible) facts.push({ label: 'Credit', value: 'Credit eligible' });
  return facts;
}

/** Bind a Becomuna response to reference items carrying governed offers.
 * Malformed entries are omitted, never repaired; a malformed envelope fails.
 * Dates are shown in the site's time zone (IANA name; default UTC). */
export function bindPublicOfferings(response, { appOrigin, limit = PUBLIC_OFFERINGS_CONTRACT.maxItems, timeZone = 'UTC' } = {}) {
  const origin = applicationOrigin(appOrigin);
  try { new Intl.DateTimeFormat('en-US', { timeZone }); } catch { throw Error('Invalid site time zone'); }
  if (!record(response) || !Array.isArray(response.items)) throw Error('Invalid Becomuna public offering response');
  const max = Math.max(0, Math.min(Number.isInteger(limit) ? limit : 0, PUBLIC_OFFERINGS_CONTRACT.maxItems));
  const items = [];
  const seen = new Set();
  let omitted = 0;
  for (const entry of response.items) {
    const value = offering(entry);
    if (!value || seen.has(value.deploymentId) || items.length >= max) { omitted += 1; continue; }
    seen.add(value.deploymentId);
    items.push({
      id: 'offering-' + value.deploymentId,
      kind: PUBLIC_OFFERINGS_CONTRACT.itemKind,
      title: value.title,
      ...(value.description ? { summary: value.description } : {}),
      offer: {
        facts: offerFacts(value, timeZone),
        action: { kind: entryActions[value.entry.step], href: origin + value.action.path },
      },
    });
  }
  return { items, omitted };
}
