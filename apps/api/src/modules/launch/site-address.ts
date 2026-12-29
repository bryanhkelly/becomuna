import { isPlatformHostname } from './domain-provider.js';

/** Names under the site address domain that belong to the platform, its mail
 * or its other services. No site is given one, whatever its organization is
 * called. The names with their own DNS records need their own routes too. */
const reservedLabels = new Set([
  'account',
  'accounts',
  'admin',
  'aepistle',
  'api',
  'app',
  'assets',
  'auth',
  'autodiscover',
  'becomuna',
  'billing',
  'blog',
  'cdn',
  'dev',
  'docs',
  'ftp',
  'help',
  'imap',
  'login',
  'lyncdiscover',
  'mail',
  'mx',
  'ns1',
  'ns2',
  'pop',
  'preview',
  'sip',
  'sites',
  'smtp',
  'staging',
  'static',
  'status',
  'support',
  'test',
  'webmail',
  'www',
]);

/** The addresses a site may have under the site address domain, best first:
 * its organization's name, then the organization and site names together for
 * an organization with more than one site.
 *
 * Only claimed names count. One organization holds each, now and after a
 * rename, so no site can take an address that reads as another organization.
 * A claimed name has no double hyphen, so the two forms never meet. */
export function siteAddressCandidates(
  domain: string,
  names: { organizationSlug: string | null; siteSlug: string | null },
  appOrigin: string | undefined,
): string[] {
  const { organizationSlug, siteSlug } = names;
  if (!organizationSlug) return [];
  const labels = [
    ...(reservedLabels.has(organizationSlug) ? [] : [organizationSlug]),
    // `xn--` marks an internationalized name, which this would not be.
    ...(siteSlug && organizationSlug !== 'xn'
      ? [organizationSlug + '--' + siteSlug]
      : []),
  ];
  return labels
    .filter((label) => label.length <= 63)
    .map((label) => label + '.' + domain)
    .filter((hostname) => !isPlatformHostname(hostname, undefined, appOrigin));
}

export function isSiteAddress(hostname: string, domain: string | undefined) {
  return domain !== undefined && hostname.endsWith('.' + domain);
}
