import { addressSlug } from '@becomuna/sdk';

/** The names in a site's address: the saved ones, or a suggestion made from
 * the organization's and site's names until an administrator saves them. */
export function siteAddressNames(profile: {
  organizationName: string;
  organizationSlug: string | null;
  name: string;
  siteSlug: string | null;
}) {
  const organizationSlug =
    profile.organizationSlug ?? addressSlug(profile.organizationName);
  const siteSlug = profile.siteSlug ?? addressSlug(profile.name);
  return {
    organizationSlug,
    siteSlug,
    saved: Boolean(profile.organizationSlug && profile.siteSlug),
    /** Empty when a name has no letters or numbers an address can use. */
    path:
      organizationSlug && siteSlug ? `/o/${organizationSlug}/${siteSlug}` : '',
  };
}
