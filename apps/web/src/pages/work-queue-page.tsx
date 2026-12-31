import {
  PageSection,
  QueryState,
  RecordList,
  RecordRow,
} from '@becomuna/brentwood';
import { WorkQueuePage as WorkQueueView } from '@becomuna/brentwood/pages';
import { iterateCollection } from '@becomuna/sdk';
import { useSearchParams } from 'react-router-dom';
import { TutoringArrangementDrawer } from '../components/tutoring-arrangement.js';
import { useGuardedNavigate } from '../components/unsaved-changes-guard.js';
import { unwrap } from '../lib/api.js';
import { codeLabel } from '../lib/format.js';
import { navigationContext } from '../navigation-model.js';
import { useOptionalSdkQuery } from '../lib/query.js';
import { queryView } from '../lib/page-state.js';
import { recordPath } from '../lib/record-routes.js';
import { useUrlChoice } from '../lib/url-state.js';
import { SavedViews } from '../components/saved-views.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  workByUrgency,
  workKindChoices,
  workKindIds,
  workKindName,
  workSummary,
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
      summary={workSummary(work.list, type || undefined)}
      kinds={choices}
      kind={type}
      onKindChange={(kind) =>
        setType(workKindIds.find((item) => item === kind) ?? '')
      }
      savedViews={<SavedViews list="work" />}
      state={queryView(
        work,
        'Checking what is waiting.',
        'What is waiting for you could not be loaded.',
      )}
      onRetry={() => void work.refetch().catch(() => undefined)}
      groups={sections.map((section) => ({
        id: section.id,
        title: section.title,
        total: section.total,
        items: section.tasks.map((item) => ({
          id: item.id,
          title: item.title,
          kind: workKindName(item.kind),
          ...(item.description ? { detail: item.description } : {}),
          ...(item.dueLabel ? { due: item.dueLabel } : {}),
          ...(item.status
            ? {
                status: { label: item.status, tone: item.tone ?? 'neutral' },
              }
            : {}),
          action: {
            label: item.actionLabel ?? 'Open',
            onSelect: () => open(items.indexOf(item)),
          },
        })),
      }))}
      {...(work.list.more
        ? {
            more: {
              shown: items.length,
              total: waiting,
              onMore: work.showMore,
              loading: work.loading,
            },
          }
        : {})}
      {...(scorerOnly
        ? {
            related: (
              <PageSection
                title="Class gradebooks"
                {...(classes.data?.complete === false
                  ? {
                      description:
                        'Additional classes may exist beyond these results.',
                    }
                  : {})}
              >
                <QueryState
                  state={queryView(
                    classes,
                    'Loading class gradebooks.',
                    'Class gradebooks could not be loaded.',
                  )}
                  onRetry={() => void classes.refetch()}
                >
                  <RecordList
                    label="Class gradebooks"
                    empty="No class gradebooks yet"
                  >
                    {(classes.data?.items ?? []).map((item) => (
                      <RecordRow
                        key={item.id}
                        title={item.title}
                        href={recordPath({
                          kind: 'class',
                          classId: item.id,
                          view: { as: 'teaching', tab: 'grades' },
                        })}
                        detail={codeLabel(item.state)}
                      />
                    ))}
                  </RecordList>
                </QueryState>
              </PageSection>
            ),
          }
        : {})}
      overlays={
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
      }
    />
  );
}
