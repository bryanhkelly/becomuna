import {
  Button,
  EmptyState,
  Inline,
  Notice,
  PageSection,
  QueryState,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { TeachingDashboardPage as WorkQueueView } from '@becomuna/brentwood/pages';
import { iterateCollection } from '@becomuna/sdk';
import { useGuardedNavigate } from '../components/unsaved-changes-guard.js';
import { unwrap } from '../lib/api.js';
import { homeReads } from '../lib/home-tasks.js';
import { navigationContext } from '../navigation-model.js';
import { useOptionalSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';
import { workGroupTitle } from '../lib/staff-work.js';
import { useStaffWork } from '../lib/staff-work-queries.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { recordWindow } from '../lib/window-state.js';

/**
 * Everything waiting for the person in their staff roles, one list for each
 * kind of work. Each item opens where it is done.
 */
export function WorkQueuePage() {
  const { client, headers, session, scopeKey } = useScopedSdk();
  const navigate = useGuardedNavigate();
  const work = useStaffWork();
  const { loading, failed } = homeReads(work.reads);
  const groups = work.groups.filter((group) => group.items.length);
  const context = session ? navigationContext(session) : undefined;
  // Someone who scores but does not teach has no My Teaching page, so their
  // class gradebooks open from here.
  const scorerOnly =
    context?.experience('scorer') === true && !context.experience('teacher');
  const classes = useOptionalSdkQuery(
    scorerOnly,
    `${scopeKey}:work:scored-classes`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/teaching-classes', {
              headers,
              signal,
              params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
            }),
          ),
        { maxPages: 4, signal },
      ),
  );
  const retry = () => {
    for (const read of work.reads)
      if (read.error != null) void read.refetch().catch(() => undefined);
  };
  return (
    <WorkQueueView
      frameId="main-content"
      mode="instructor"
      title="Work queue"
      subtitle="What is waiting for you, in one place."
      metrics={[]}
      related={
        <Stack gap="relaxed">
          {failed ? (
            <Stack>
              <Notice tone="attention">
                Some lists could not be checked, so more may be waiting than
                this page shows.
              </Notice>
              <Inline>
                <Button variant="secondary" onClick={retry}>
                  Try again
                </Button>
              </Inline>
            </Stack>
          ) : null}
          {groups.map((group) => (
            <PageSection
              key={group.id}
              title={workGroupTitle(group)}
              headingLevel="h3"
              gap="compact"
            >
              <RecordList label={group.title} presentation="plain">
                {group.items.map((item) => (
                  <RecordRow
                    key={item.id}
                    title={item.title}
                    detail={[item.description, item.dueLabel]
                      .filter(Boolean)
                      .join(' · ')}
                    status={
                      item.status ? (
                        <StatusBadge tone={item.tone ?? 'neutral'}>
                          {item.status}
                        </StatusBadge>
                      ) : undefined
                    }
                    actions={
                      <Button
                        variant="outline"
                        aria-label={`${item.actionLabel}: ${item.title}`}
                        onClick={() => void navigate(item.href)}
                      >
                        {item.actionLabel}
                      </Button>
                    }
                  />
                ))}
              </RecordList>
            </PageSection>
          ))}
          {loading ? (
            <QueryState loading="Checking what is waiting." />
          ) : !groups.length && !failed ? (
            <EmptyState title="Nothing is waiting for you" />
          ) : null}
        </Stack>
      }
      {...(scorerOnly
        ? {
            teachingClasses: {
              presentation: 'gradebooks' as const,
              onRetry: () => void classes.refetch(),
              state: recordWindow(
                classes,
                (data) =>
                  data.items.map((item) => ({
                    id: item.id,
                    title: item.title,
                    href: recordPath({
                      kind: 'class',
                      classId: item.id,
                      view: { as: 'teaching', tab: 'grades' },
                    }),
                    status: { label: item.state, tone: 'neutral' as const },
                    delivery: item.deliveryMode,
                    starts: '',
                  })),
                'Class gradebooks could not be loaded.',
                (data) =>
                  data.complete
                    ? undefined
                    : 'Additional classes may exist beyond these results.',
              ),
            },
          }
        : {})}
    />
  );
}
