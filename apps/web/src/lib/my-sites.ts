import type { paths } from '@becomuna/sdk';
import { useNavigate } from 'react-router-dom';
import { unwrap } from './api.js';
import { useSdkQuery } from './query.js';
import { useSession } from './session.js';
import { useScopedSdk } from './use-scoped-sdk.js';

export type MySite =
  paths['/api/v1/me/sites']['get']['responses'][200]['content']['application/json']['items'][number];

/**
 * The sites the signed-in person can manage, in every organization where they
 * hold a role. Sites with an open launch come first, then sites never
 * launched, then the rest.
 */
export function useMySites(enabled = true) {
  const { client, scopeKey } = useScopedSdk();
  return useSdkQuery(`${scopeKey}:my-sites:${enabled}`, async (signal) =>
    enabled
      ? unwrap(await client.GET('/api/v1/me/sites', { signal })).items
      : undefined,
  );
}

/** A site whose setup is unfinished: its launch is open or never started. */
export function unfinishedSite(sites: readonly MySite[]): MySite | undefined {
  return sites.find((site) => site.openLaunchId || !site.launchCompleted);
}

/** Where a site's unfinished setup continues. */
export function launchStudioHref(site: MySite): string {
  return site.openLaunchId && site.operationId
    ? `/organizations/${site.organizationId}/operations/${site.operationId}/sites/${site.siteId}/launches/${site.openLaunchId}/studio`
    : `/organizations/${site.organizationId}/sites/${site.siteId}/launch`;
}

export function siteSettingsHref(site: MySite): string {
  return `/organizations/${site.organizationId}/sites/${site.siteId}/settings`;
}

/**
 * Opens a page of one of the person's sites, first switching the workspace to
 * the site's organization when it is not already selected: its pages read in
 * that workspace.
 */
export function useOpenSite() {
  const navigate = useNavigate();
  const { session, selectOrganization } = useSession();
  return async (site: MySite, href: string) => {
    if (session?.workspace.organizationId !== site.organizationId) {
      try {
        await selectOrganization(site.organizationId);
      } catch {
        // The page explains the workspace it needs; the person can switch.
      }
    }
    await navigate(href, { replace: true });
  };
}
