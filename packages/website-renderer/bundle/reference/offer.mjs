import { escapeHtml } from './util.mjs';

/** Governed offer presentation for collection items and detail pages.
 *
 * An offer is display-ready data supplied by an authorized operational
 * binding (for example Becomuna public offerings): up to four short facts
 * and one action. The renderer formats nothing, invents nothing and never
 * claims availability; it only presents what the binding supplied. The
 * action is an absolute HTTPS destination that opens at the top level.
 */
export const OFFER_LIMITS = Object.freeze({ facts: 4, labelLength: 40, valueLength: 80 });
export const OFFER_ACTIONS = Object.freeze({
  purchase: 'Buy',
  register: 'Register',
  waitlist: 'Join the waitlist',
  apply: 'Apply',
  request: 'Ask for a place',
  details: 'See details',
});

const plain = (value) => value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
const text = (value, max) => typeof value === 'string' && value.trim() !== '' && value.length <= max && !/[\u0000-\u001f]/.test(value);

export function offerHref(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) return null;
  return url.href;
}

/** Returns an error message, or null when the offer is valid. */
export function offerError(offer) {
  if (!plain(offer)) return 'Invalid offer';
  for (const key of Object.keys(offer)) if (!['facts', 'action'].includes(key)) return 'Unknown offer field';
  const facts = offer.facts ?? [];
  if (!Array.isArray(facts) || facts.length > OFFER_LIMITS.facts) return 'Invalid offer facts';
  for (const fact of facts) {
    if (!plain(fact) || Object.keys(fact).some((key) => !['label', 'value'].includes(key))) return 'Invalid offer fact';
    if (!text(fact.label, OFFER_LIMITS.labelLength) || !text(fact.value, OFFER_LIMITS.valueLength)) return 'Invalid offer fact';
  }
  const action = offer.action;
  if (!plain(action) || Object.keys(action).some((key) => !['kind', 'href'].includes(key))) return 'Invalid offer action';
  if (!Object.hasOwn(OFFER_ACTIONS, action.kind) || !offerHref(action.href)) return 'Invalid offer action';
  return null;
}

/** Offer markup; empty when the item has no valid offer. */
export function offerHtml(item) {
  const offer = item?.offer;
  if (offer === undefined || offerError(offer)) return '';
  const facts = (offer.facts ?? []).map((fact) =>
    `<div><dt>${escapeHtml(fact.label)}</dt><dd>${escapeHtml(fact.value)}</dd></div>`).join('');
  const label = OFFER_ACTIONS[offer.action.kind];
  // Nothing can be started from a details link, so it never looks like the page's main action.
  const tone = offer.action.kind === 'details' ? 'wt-btn wt-btn--ghost' : 'wt-btn';
  return `${facts ? `<dl class="wt-offer">${facts}</dl>` : ''}<p class="wt-offer__actions"><a class="${tone} wt-offer__action" href="${escapeHtml(offerHref(offer.action.href))}" target="_top" rel="noopener noreferrer" data-activity-action="website.offer.${offer.action.kind}">${escapeHtml(label)}<span class="wt-sr"> ${escapeHtml(item.title)}</span></a></p>`;
}

/** Text for the bounded search index. */
export function offerText(item) {
  if (item?.offer === undefined || offerError(item.offer)) return '';
  return (item.offer.facts ?? []).map((fact) => fact.value).join(' ');
}

export function offerStyles() {
  return `
/* Shared offer facts and action; pack identity comes from tokens and presentation. */
.wt-item__body>.wt-offer{display:flex;flex-wrap:wrap;gap:.45rem 1.25rem;margin:.35rem 0 0}
.wt-offer>div{display:grid;gap:.1rem;min-width:0}
.wt-offer dt{color:var(--wt-muted);font-size:.72rem;font-weight:600;letter-spacing:.04em;text-transform:uppercase}
.wt-offer dd{margin:0;font-weight:600;font-variant-numeric:tabular-nums}
.wt-item__body>.wt-offer__actions{margin:auto 0 0;padding-top:.65rem}
.wt-item:not(.wt-collection--list>.wt-item):has(>.wt-item__body>.wt-offer__actions){display:flex;flex-direction:column}
.wt-item>.wt-item__body:has(>.wt-offer__actions){flex:1 1 auto}
.wt-item__body:has(>.wt-offer__actions){display:flex;flex-direction:column;gap:.4rem}
.wt-collection--tiles .wt-offer,.wt-collection--tiles .wt-offer__actions{justify-content:center;text-align:center}
.wt-collection--list .wt-offer__actions,.wt-collection--grouped .wt-offer__actions{padding-top:.45rem}
.wt-spotlight>.wt-offer{display:flex;flex-wrap:wrap;gap:.45rem 1.25rem;margin:.55rem 0 0}
.wt-spotlight>.wt-offer__actions{margin:.65rem 0 0}
.wt-detail__copy>.wt-offer{display:flex;flex-wrap:wrap;gap:.45rem 1.25rem;margin:1rem 0 0}
.wt-detail__copy>.wt-offer__actions{margin:1rem 0}
`.trim();
}
