import {
  Button,
  EmptyState,
  Field,
  Inline,
  Notice,
  PageSection,
  QueryState,
  RecordList,
  RecordRow,
  Select,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { TeachingDashboardPage as WorkQueueView } from '@becomuna/brentwood/pages';
import { iterateCollection } from '@becomuna/sdk';
import { useSearchParams } from 'react-router-dom';
import { TutoringArrangementDrawer } from '../components/tutoring-arrangement.js';
import { useGuardedNavigate } from '../components/unsaved-changes-guard.js';
import { unwrap } from '../lib/api.js';
import { homeReads } from '../lib/home-tasks.js';
import { navigationContext } from '../navigation-model.js';
import { useOptionalSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';
import { workByUrgency, workGroupTitle } from '../lib/staff-work.js';
import { useStaffWork } from '../lib/staff-work-queries.js';
import { useUrlChoice } from '../lib/url-state.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { recordWindow } from '../lib/window-state.js';
import { setWorkRun } from '../lib/work-run.js';

/**
 * Everything waiting for the person in their staff roles, the most urgent
 * first, narrowed to one kind of work when they choose. Each item opens where
 * it is done and leads on to the next one.
 */
export function WorkQueuePage() {
  const { client, headers, session, scopeKey } = useScopedSdk();
  const navigate = useGuardedNavigate();
  const work = useStaffWork();
  const { loading, failed } = homeReads(work.reads);
  const [search, setSearch] = useSearchParams();
  const [type, setType] = useUrlChoice<string>(
    'type',
    ['', ...work.groups.map((group) => group.id)],
    '',
  );
  const waiting = work.groups.filter((group) => group.items.length);
  const chosen = work.groups.find((group) => group.id === type);
  // Kinds that can still be chosen: those with work, and the one showing.
  const kinds = work.groups.filter(
    (group) => group.items.length || group === chosen,
  );
  // Held back until every list has answered: a later one can hold more urgent
  // work, and rows would otherwise move while the person is choosing.
  const sections = loading
    ? []
    : workByUrgency(chosen ? [chosen] : work.groups);
  const items = sections.flatMap((section) => section.items);
  const open = (position: number) => {
    const item = items[position];
    if (!item) return;
    setWorkRun({
      scope: scopeKey,
      position,
      items: items.map((entry) => ({
        id: entry.id,
        label: `${entry.actionLabel}, ${entry.title}`,
        href: entry.href,
      })),
    });
    void navigate(item.href);
  };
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
          {!loading && (chosen || waiting.length > 1) ? (
            <Field label="Show">
              <Select
                value={type}
                onChange={(event) => setType(event.target.value)}
              >
                <option value="">All work</option>
                {kinds.map((group) => (
                  <option key={group.id} value={group.id}>
                    {workGroupTitle(group)}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          {sections.map((section) => (
            <PageSection
              key={section.id}
              title={workGroupTitle(section)}
              headingLevel="h3"
              gap="compact"
            >
              <RecordList label={section.title} presentation="plain">
                {section.items.map((item) => (
                  <RecordRow
                    key={item.id}
                    title={item.title}
                    detail={[item.kind, item.description, item.dueLabel]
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
                        onClick={() => open(items.indexOf(item))}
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
          ) : !sections.length && !failed ? (
            <EmptyState
              title={
                chosen
                  ? 'Nothing of this kind is waiting for you'
                  : 'Nothing is waiting for you'
              }
            />
          ) : null}
          <TutoringArrangementDrawer
            entitlementId={search.get('tutoring')}
            onClose={() =>
              setSearch(
                (current) => {
                  const next = new URLSearchParams(current);
                  next.delete('tutoring');
                  return next;
                },
                { replace: true },
              )
            }
          />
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
