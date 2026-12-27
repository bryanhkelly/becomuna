import { PageFrame, Spinner } from '@becomuna/brentwood';
import { useEffect } from 'react';
import {
  matchPath,
  Navigate,
  useLocation,
  useParams,
  type Location,
} from 'react-router-dom';
import { registerSiteAddress, toAppPath } from '../lib/address.js';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { NotFoundPage } from '../pages/not-found-page.js';

const siteOf = (location: Location) =>
  (
    matchPath(
      '/organizations/:organizationId/sites/:siteId/*',
      location.pathname,
    ) ??
    matchPath(
      '/organizations/:organizationId/operations/:operationId/sites/:siteId/*',
      location.pathname,
    )
  )?.params;

/** Learns the claimed names of the site being managed, so its pages show
 * `/o/<organization>/<site>` in place of record ids. */
export function SiteAddressNames() {
  const { organizationId = '', siteId = '' } = siteOf(useLocation()) ?? {};
  const { client, scopeKey, session } = useScopedSdk();
  const workspace = session?.workspace;
  // The site's names are part of its profile, which its managers read.
  const enabled = Boolean(
    siteId &&
    workspace?.state === 'resolved' &&
    workspace.organizationId === organizationId &&
    workspace.capabilities.includes('manage_organization') &&
    (!workspace.siteScoped || workspace.siteId === siteId),
  );
  const headers = { 'x-becomuna-organization': organizationId };
  const path = { organizationId, siteId };
  // Both reads share the site settings page's keys, so neither repeats there
  // and claiming a name updates the address.
  const profile = useSdkQuery(
    enabled
      ? `${scopeKey}:site-profile:/organizations/${organizationId}/sites/${siteId}`
      : `${scopeKey}:site-address:none`,
    async (signal) =>
      enabled
        ? unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/sites/{siteId}/profile',
              { headers, signal, params: { path } },
            ),
          )
        : null,
  );
  const named = Boolean(
    profile.data?.organizationSlug && profile.data.siteSlug,
  );
  const site = useSdkQuery(
    named
      ? `${scopeKey}:site-settings:${organizationId}:${siteId}`
      : `${scopeKey}:site-address:unnamed`,
    async (signal) =>
      named
        ? unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/sites/{siteId}',
              { headers, signal, params: { path } },
            ),
          )
        : null,
  );
  const organizationSlug = profile.data?.organizationSlug;
  const siteSlug = profile.data?.siteSlug;
  const operationId = site.data?.operationId ?? undefined;
  useEffect(() => {
    if (organizationSlug && siteSlug)
      registerSiteAddress({
        organizationId,
        siteId,
        organizationSlug,
        siteSlug,
        operationId,
      });
  }, [organizationId, siteId, organizationSlug, siteSlug, operationId]);
  return null;
}

/** Opens `/o/<organization>/<site>/…` when it is entered directly: resolves
 * the names within the person's own access, then shows the page itself. */
export function SiteAddressPage() {
  const { organizationSlug = '', siteSlug = '' } = useParams();
  const location = useLocation();
  const { client, scopeKey, headers } = useScopedSdk();
  const resolved = useSdkQuery(
    `${scopeKey}:site-address:${organizationSlug}/${siteSlug}`,
    async (signal) => {
      const identity = unwrap(
        await client.GET(
          '/api/v1/site-route-identities/{organizationSlug}/{siteSlug}',
          { headers, signal, params: { path: { organizationSlug, siteSlug } } },
        ),
      );
      const { organizationId, siteId } = identity;
      const site = unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/sites/{siteId}',
          {
            headers: { 'x-becomuna-organization': organizationId },
            signal,
            params: { path: { organizationId, siteId } },
          },
        ),
      );
      registerSiteAddress({
        ...identity,
        operationId: site.operationId ?? undefined,
      });
      return identity;
    },
  );
  const here = location.pathname + location.search + location.hash;
  const page = resolved.data ? toAppPath(here) : here;
  if (page !== here) return <Navigate to={page} replace />;
  if (resolved.loading)
    return (
      <PageFrame id="main-content" tabIndex={-1}>
        <Spinner label="Opening the site." />
      </PageFrame>
    );
  return <NotFoundPage />;
}
