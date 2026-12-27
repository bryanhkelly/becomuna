import { Stack } from '@becomuna/brentwood';
import { SiteLeaderDashboardPage as SiteLeaderDashboardView } from '@becomuna/brentwood/pages';
import {
  HomeHighlights,
  HomeRecentPages,
  HomeTaskQueue,
  ViewReporting,
} from '../components/home-panels.js';
import { unwrap } from '../lib/api.js';
import { queryFailure } from '../lib/collection-view.js';
import {
  homeReads,
  localDaysRange,
  scheduleEntries,
  type HomeTask,
} from '../lib/home-tasks.js';
import { useHomeCalendar, usePersonalTasks } from '../lib/home-work.js';
import { launchStudioHref, useMySites, type MySite } from '../lib/my-sites.js';
import { useOrganizationPrograms } from '../lib/programs.js';
import { useOptionalSdkQuery } from '../lib/query.js';
import { localDateKey } from '../lib/school-operations.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

/** The site this Home describes: the selected one, or the only one. */
export function homeSite(
  sites: readonly MySite[],
  organizationId: string | null | undefined,
  siteId: string | null | undefined,
): MySite | undefined {
  const own = sites.filter((site) => site.organizationId === organizationId);
  return (
    own.find((site) => site.siteId === siteId) ??
    (own.length === 1 ? own[0] : undefined)
  );
}

/** Setup that is started and unfinished, or never started. */
export function siteSetupTasks(
  sites: readonly MySite[],
  organizationId: string | null | undefined,
): HomeTask[] {
  return sites
    .filter(
      (site) =>
        site.organizationId === organizationId &&
        (site.openLaunchId || !site.launchCompleted),
    )
    .map((site) => ({
      id: `site:${site.siteId}`,
      title: `${site.openLaunchId ? 'Continue' : 'Start'} setting up ${site.siteName}`,
      actionLabel: 'Open site setup',
      actionAllowed: true,
      href: launchStudioHref(site),
    }));
}

/** A site leader's Home: what needs them, today, then the state of the site. */
export function SiteLeaderHomePage() {
  const { client, headers, session, scopeKey } = useScopedSdk();
  const workspace = session?.workspace;
  const organizationId = workspace?.organizationId;
  const sites = useMySites();
  const site = homeSite(sites.data ?? [], organizationId, workspace?.siteId);
  const programs = useOrganizationPrograms();
  const personal = usePersonalTasks();
  const calendar = useHomeCalendar(0, 0);
  const website = useOptionalSdkQuery(
    Boolean(site?.operationId),
    `${scopeKey}:home-website:${site?.siteId ?? 'none'}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites',
          {
            headers,
            signal,
            params: {
              path: {
                organizationId: site?.organizationId ?? '',
                operationId: site?.operationId ?? '',
                siteId: site?.siteId ?? '',
              },
            },
          },
        ),
      ),
  );
  const operationId = workspace?.operationId;
  const today = localDateKey(
    new Date(localDaysRange(new Date(), 0, 0).startsAt),
  );
  const attendance = useOptionalSdkQuery(
    Boolean(operationId && workspace?.capabilities.includes('read_attendance')),
    `${scopeKey}:home-attendance:${operationId ?? 'none'}:${today}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/daily-attendance/period-summary', {
          headers,
          signal,
          params: {
            query: { operationId: operationId ?? '', from: today, to: today },
          },
        }),
      ),
  );
  const day = attendance.data?.items.find(
    (item) => item.attendanceDate === today,
  );
  const reads = homeReads([sites, ...personal.reads, calendar]);
  const failure = queryFailure(sites);
  const published = website.data?.items.some(
    (item) => item.publishedRevision !== null,
  );
  return (
    <SiteLeaderDashboardView
      frameId="main-content"
      loading={
        (sites.loading && sites.data === undefined) ||
        (calendar.loading && calendar.data === undefined)
      }
      {...(failure !== undefined ? { error: failure } : {})}
      onRetry={() => void sites.refetch().catch(() => undefined)}
      snapshot={{
        name:
          site?.siteName ?? workspace?.organizationName ?? 'Your organization',
        ...(programs.data?.complete
          ? { programs: programs.data.items.length }
          : {}),
        ...(website.data
          ? {
              website: published
                ? { label: 'Published', tone: 'success' as const }
                : { label: 'Not published', tone: 'neutral' as const },
            }
          : {}),
        ...(day && Number(day.expected) > 0
          ? {
              attendanceCoverage: {
                value: Number(day.marked),
                max: Number(day.expected),
              },
            }
          : {}),
        schedule: scheduleEntries(calendar.data?.items ?? [], calendar.range),
      }}
      tasks={
        <HomeTaskQueue
          tasks={[
            ...siteSetupTasks(sites.data ?? [], organizationId),
            ...personal.tasks,
          ]}
          {...reads}
        />
      }
      related={
        <Stack>
          <HomeHighlights />
          <HomeRecentPages />
          <ViewReporting />
        </Stack>
      }
    />
  );
}
