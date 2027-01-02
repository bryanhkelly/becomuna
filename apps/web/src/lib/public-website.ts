import { formatDate } from './format.js';
import { formatPrice } from './learner-purchase.js';
import { recordPath } from './record-routes.js';

/** An address on Becomuna itself: organization and site names, `harbor--new-hall`. */
const includedAddress = /^[a-z0-9]+(?:-[a-z0-9]+)*--[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Where the public opens the website at one of its addresses. */
export function publicWebsitePath(address: string): string {
  return `/public/websites/${encodeURIComponent(address)}`;
}

/** A website's address on Becomuna, in words for the people who run it. */
export function websiteAddressFact(
  read:
    | { state: string; address: string | null; siteAddress?: string | null }
    | null
    | undefined,
  origin: string,
): { text: string; href?: string } | undefined {
  if (read?.state === 'live' && read.siteAddress) {
    const href = 'https://' + read.siteAddress;
    return { text: href, href };
  }
  if (read?.state === 'live' && read.address) {
    const href = origin + publicWebsitePath(read.address);
    return { text: href, href };
  }
  return read?.state === 'awaiting_launch_approval'
    ? { text: 'Opens when the site has launch approval' }
    : undefined;
}

/** A public address is a lookup key, never an arbitrary request URL. */
export function normalizePublicHostname(input: string): string | null {
  const hostname = input.trim().toLowerCase();
  if (hostname.length > 253 || hostname.length < 4) return null;
  if (includedAddress.test(hostname)) return hostname;
  const labels = hostname.split('.');
  if (labels.length < 2) return null;
  if (
    !labels.every((label) =>
      /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label),
    )
  ) {
    return null;
  }
  return hostname;
}

const discoverPath =
  /^\/discover\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Follow only the in-app purchase or registration route the API names for
 * this exact deployment; never an external or tenant-authored destination. */
export function publicOfferingDestination(offering: {
  deploymentId: string;
  action: { path: string };
}): string | undefined {
  return discoverPath.test(offering.action.path) &&
    offering.action.path ===
      recordPath({ kind: 'offering', deploymentId: offering.deploymentId })
    ? offering.action.path
    : undefined;
}

const entryWords = {
  admission: ['Applications open', 'Applications close', 'Applications closed'],
  approval: ['Requests open', 'Requests close', 'Requests closed'],
  open: ['Registration opens', 'Registration closes', 'Registration closed'],
} as const;

/** Whether a visitor can get in today, and the date or state that says so, in
 * the same words as the website's own program cards. */
export function publicOfferingEntry(
  offering: {
    registrationClosesAt: string | null;
    entry: { policy: string | null; step: string; opensAt: string | null };
  },
  timeZone: string,
): { open: boolean; text: string | null } {
  const { policy, step, opensAt } = offering.entry;
  const [opens, closes, closed] =
    policy === 'approval'
      ? entryWords.approval
      : policy === 'admission' || step === 'apply'
        ? entryWords.admission
        : entryWords.open;
  const on = (value: string) => formatDate(value, { timeZone });
  switch (step) {
    case 'closed':
      return { open: false, text: closed };
    case 'wait_for_class':
    case 'wait_until_open':
      return {
        open: false,
        text: opensAt ? `${opens} ${on(opensAt)}` : 'Not open yet',
      };
    default:
      return {
        open: true,
        text: offering.registrationClosesAt
          ? `${closes} ${on(offering.registrationClosesAt)}`
          : null,
      };
  }
}

/** Display the lowest known price only within one currency, independently of
 * API ordering. An absent price is not a promise of free registration. */
export function publicOfferingPriceSummary(
  prices: readonly { amount: string; currency: string }[],
): string | undefined {
  if (!prices.length) return undefined;
  const values: { label: string; units: bigint; currency: string }[] = [];
  for (const price of prices) {
    if (typeof price.amount !== 'string' || typeof price.currency !== 'string')
      return 'See pricing options';
    const match = /^(\d{1,18})(?:\.(\d{1,6}))?$/.exec(price.amount);
    if (!match || !/^[A-Z]{3}$/.test(price.currency))
      return 'See pricing options';
    const whole = (match[1] ?? '0').replace(/^0+(?=\d)/, '');
    const fraction = match[2] ?? '';
    const units = BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, '0'));
    values.push({
      label: formatPrice(
        whole + (fraction ? '.' + fraction : ''),
        price.currency,
      ),
      units,
      currency: price.currency,
    });
  }
  if (new Set(values.map((price) => price.currency)).size > 1)
    return 'See pricing options by currency';
  const minimum = values.reduce((min, price) =>
    price.units < min.units ? price : min,
  );
  const varies = values.some((price) => price.units !== minimum.units);
  if (varies && minimum.units === 0n) return 'Free option available';
  return (varies ? 'From ' : '') + minimum.label;
}

/** Whether the server-rendered site document already presents live
 * offerings inside the site's own design (renderer 1.16.0 page binding, carried into 1.26.0). */
export function renderedSiteEmbedsOfferings(
  content: Record<string, unknown>,
): boolean {
  const rendered = content['renderedWebsite'];
  if (!rendered || typeof rendered !== 'object' || Array.isArray(rendered)) {
    return false;
  }
  const offerings = (rendered as Record<string, unknown>)['offerings'];
  return (
    !!offerings &&
    typeof offerings === 'object' &&
    !Array.isArray(offerings) &&
    Array.isArray((offerings as Record<string, unknown>)['pageIds'])
  );
}

/** The site's own domain this page was opened at, or null on Becomuna itself.
 * Only a build that knows its own origin can tell the two apart. */
export function siteOwnDomain(
  hostname: string,
  appOrigin: string | undefined,
): string | null {
  if (
    !appOrigin ||
    hostname === new URL(appOrigin).hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.workers.dev') ||
    /^[\d.]+$/.test(hostname)
  ) {
    return null;
  }
  return normalizePublicHostname(hostname);
}

/** A domain's connection, in words for the people who run the site. */
export function domainFacts(
  domain: { hostname: string; state: string; connection?: string },
  target: string | null,
): { label: string; value: string }[] {
  const status =
    domain.state === 'active'
      ? 'Connected. It opens your published website'
      : domain.state === 'verified'
        ? 'Connected. It opens when the site has launch approval'
        : !target
          ? 'Saved. Connecting domains is not available yet'
          : domain.connection === 'unconfirmed'
            ? 'Could not check right now. Request it again in a few minutes'
            : 'Waiting for the DNS record. Request it again to check';
  return [
    { label: domain.hostname, value: status },
    ...(target && domain.state === 'pending'
      ? [
          { label: 'DNS record type', value: 'CNAME' },
          { label: 'DNS record name', value: domain.hostname },
          { label: 'DNS record target', value: target },
        ]
      : []),
  ];
}
