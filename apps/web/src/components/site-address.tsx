import {
  Button,
  Inline,
  Notice,
  PageFrame,
  Spinner,
  Stack,
} from '@becomuna/brentwood';
import { useEffect, useState } from 'react';
import {
  matchPath,
  Navigate,
  useLocation,
  useParams,
  type Location,
} from 'react-router-dom';
import { registerSiteAddress, toAppPath } from '../lib/address.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { unwrap } from '../lib/api.js';
import { useMySites } from '../lib/my-sites.js';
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
 * the names within the person's own access, then shows the page itself. An old
 * name opens the site at its current address. */
export function SiteAddressPage() {
  const { organizationSlug = '', siteSlug = '', '*': rest = '' } = useParams();
  const location = useLocation();
  const { client, scopeKey, session } = useScopedSdk();
  const workspaceOrganizationId = session?.workspace.organizationId;
  const resolved = useSdkQuery(
    `${scopeKey}:site-address:${organizationSlug}/${siteSlug}`,
    async (signal) => {
      // No workspace is named, so a site in another of the person's
      // organizations is found too.
      const identity = unwrap(
        await client.GET(
          '/api/v1/site-route-identities/{organizationSlug}/{siteSlug}',
          { signal, params: { path: { organizationSlug, siteSlug } } },
        ),
      );
      const { organizationId, siteId } = identity;
      // Its pages read in its own organization's workspace.
      if (organizationId !== workspaceOrganizationId)
        return { ...identity, elsewhere: true };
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
      return { ...identity, elsewhere: false };
    },
  );
  const here = location.pathname + location.search + location.hash;
  const site = resolved.data;
  if (site?.elsewhere)
    return (
      <SiteInAnotherOrganization
        key={site.siteId}
        organizationId={site.organizationId}
        siteId={site.siteId}
        address={`/o/${site.organizationSlug}/${site.siteSlug}`}
      />
    );
  const page = site
    ? toAppPath(
        `/o/${site.organizationSlug}/${site.siteSlug}${rest && `/${rest}`}${location.search}${location.hash}`,
      )
    : here;
  if (page !== here) return <Navigate to={page} replace />;
  if (resolved.loading)
    return (
      <PageFrame id="main-content" tabIndex={-1}>
        <Spinner label="Opening the site." />
      </PageFrame>
    );
  return <NotFoundPage />;
}

/** Opening a site in another organization switches the workspace, so the
 * person chooses. The address then resolves again in that workspace. */
function SiteInAnotherOrganization({
  organizationId,
  siteId,
  address,
}: {
  organizationId: string;
  siteId: string;
  address: string;
}) {
  const { selectOrganization } = useScopedSdk();
  const sites = useMySites();
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState('');
  const known = sites.data?.find((item) => item.siteId === siteId);
  async function open() {
    setPending(true);
    setProblem('');
    try {
      await selectOrganization(organizationId);
    } catch (cause) {
      setProblem(
        requestErrorMessage(cause, 'The workspace was not changed. Try again.'),
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <h1 tabIndex={-1}>This site is in another organization</h1>
      <Stack gap="standard">
        <p>
          {known ? `${known.siteName}, in ${known.organizationName},` : address}{' '}
          is not in the organization you are working in now. Opening it switches
          your workspace.
        </p>
        {problem ? (
          <Notice tone="danger" announcement="assertive">
            {problem}
          </Notice>
        ) : null}
        <Inline gap="compact">
          <Button type="button" disabled={pending} onClick={() => void open()}>
            Switch and open the site
          </Button>
        </Inline>
      </Stack>
    </PageFrame>
  );
}
