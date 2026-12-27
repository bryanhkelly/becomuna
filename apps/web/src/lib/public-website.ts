import { recordPath } from './record-routes.js';

/** An address on Becomuna itself: organization and site names, `harbor--new-hall`. */
const includedAddress = /^[a-z0-9]+(?:-[a-z0-9]+)*--[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Where the public opens the website at one of its addresses. */
export function publicWebsitePath(address: string): string {
  return `/public/websites/${encodeURIComponent(address)}`;
}

/** A website's address on Becomuna, in words for the people who run it. */
export function websiteAddressFact(
  read: { state: string; address: string | null } | null | undefined,
  origin: string,
): { text: string; href?: string } | undefined {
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

/** Whether the server-rendered site document already presents live
 * offerings inside the site's own design (renderer 1.16.0 page binding, carried into 1.23.0). */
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
