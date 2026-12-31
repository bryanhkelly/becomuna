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
import { navigationContext } from '../navigation-model.js';
import { useOptionalSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';
import { useUrlChoice } from '../lib/url-state.js';
import { SavedViews } from '../components/saved-views.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { recordWindow } from '../lib/window-state.js';
import {
  workByUrgency,
  workKindChoices,
  workKindIds,
  workKindName,
  type WorkKind,
} from '../lib/work-items.js';
import { useWorkItems } from '../lib/work-item-queries.js';
import { setWorkRun } from '../lib/work-run.js';

/**
 * Everything waiting for the person, as staff, a learner or a guardian: the
 * most urgent first, narrowed to one kind of work when they choose. Each item
 * opens where it is done and leads on to the next one.
 */
export function WorkQueuePage() {
  const { client, headers, session, scopeKey } = useScopedSdk();
  const navigate = useGuardedNavigate();
  const [search, setSearch] = useSearchParams();
  const [type, setType] = useUrlChoice<WorkKind | ''>(
    'type',
    ['', ...workKindIds],
    '',
  );
  const all = useWorkItems();
  const narrowed = useWorkItems(type || undefined, type !== '');
  const work = type ? narrowed : all;
  const failed = work.error != null;
  const loading = work.loading && !work.data;
  const choices = workKindChoices(
    work.data ?? all.data ?? work.list,
    type || undefined,
  );
  const sections = workByUrgency(work.list.items, work.list, type || undefined);
  const items = sections.flatMap((section) => section.tasks);
  const waiting = type
    ? (work.list.kinds.find((entry) => entry.kind === type)?.count ?? 0)
    : work.list.kinds.reduce((total, entry) => total + entry.count, 0);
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
                {work.data
                  ? 'This list could not be updated, so it may be out of date.'
                  : 'What is waiting for you could not be loaded.'}
              </Notice>
              <Inline>
                <Button
                  variant="secondary"
                  onClick={() => void work.refetch().catch(() => undefined)}
                >
                  Try again
                </Button>
              </Inline>
            </Stack>
          ) : null}
          {type || choices.length > 1 ? (
            <Field label="Show">
              <Select
                value={type}
                onChange={(event) =>
                  setType(event.target.value as WorkKind | '')
                }
              >
                <option value="">All work</option>
                {choices.map((choice) => (
                  <option key={choice.id} value={choice.id}>
                    {choice.label}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <SavedViews list="work" />
          {sections.map((section) => (
            <PageSection
              key={section.id}
              title={section.heading}
              headingLevel="h3"
              gap="compact"
            >
              <RecordList label={section.title} presentation="plain">
                {section.tasks.map((item) => (
                  <RecordRow
                    key={item.id}
                    title={item.title}
                    detail={[
                      workKindName(item.kind),
                      item.description,
                      item.dueLabel,
                    ]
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
          {work.list.more ? (
            <Stack gap="compact">
              <Notice tone="info">
                {`Showing the first ${items.length} of ${waiting}.`}
              </Notice>
              <Inline>
                <Button
                  variant="secondary"
                  disabled={work.loading}
                  onClick={work.showMore}
                >
                  {work.loading ? 'Loading more' : 'Show more'}
                </Button>
              </Inline>
            </Stack>
          ) : null}
          {loading ? (
            <QueryState loading="Checking what is waiting." />
          ) : !sections.length && !failed ? (
            <EmptyState
              title={
                type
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
