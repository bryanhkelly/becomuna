import type { paths } from '@becomuna/sdk';

export type MySite =
  paths['/api/v1/me/sites']['get']['responses'][200]['content']['application/json']['items'][number];

/** Where a site's unfinished setup continues. */
export function launchStudioHref(
  site: Pick<
    MySite,
    'organizationId' | 'operationId' | 'siteId' | 'openLaunchId'
  >,
): string {
  return site.openLaunchId && site.operationId
    ? `/organizations/${site.organizationId}/operations/${site.operationId}/sites/${site.siteId}/launches/${site.openLaunchId}/studio`
    : `/organizations/${site.organizationId}/sites/${site.siteId}/launch`;
}

export function siteSettingsHref(
  site: Pick<MySite, 'organizationId' | 'siteId'>,
): string {
  return `/organizations/${site.organizationId}/sites/${site.siteId}/settings`;
}
