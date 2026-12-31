import { useAddressNames } from '../lib/use-address-name.js';
import { useSession } from '../lib/session.js';
import {
  Button,
  ClassInspector,
  Drawer,
  EmptyState,
  QueryState,
  RailNavigation,
  type RailNavigationGroup,
} from '@becomuna/brentwood';
import { ClassDirectoryPage as ClassDirectoryView } from '@becomuna/brentwood/pages';
import { iterateCollection } from '@becomuna/sdk';
import { useState } from 'react';
import { inBatches } from '../lib/in-batches.js';
import { useSearchParams } from 'react-router-dom';
import { deploymentRecordLink } from '../lib/person-record-links.js';
import { SavedViews } from '../components/saved-views.js';
import { ScopeSelector } from '../components/record-selectors.js';
import {
  formErrors,
  requiredError,
  useAdministrationForm,
} from '../lib/administration-form.js';
import { apiHeaders, unwrap, unwrapOptional } from '../lib/api';
import { useApiContext } from '../lib/api-context';
import { formatDate } from '../lib/format.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query';
import { recordPath } from '../lib/record-routes.js';
import { useUrlText } from '../lib/url-state.js';
import { localDateTimeInstant } from '../lib/personal-calendar.js';

const deliveryOptions = [
  { value: 'onsite', label: 'On-site' },
  { value: 'online_live', label: 'Online live' },
  { value: 'self_paced', label: 'Self-paced' },
  { value: 'blended', label: 'Blended' },
  { value: 'facilitated', label: 'Facilitated' },
] as const;

type DeliveryMode = (typeof deliveryOptions)[number]['value'];

function wholeNumberError(value: string, required: boolean) {
  if (!value.trim()) return required ? 'This field is required.' : undefined;
  return /^\d+$/.test(value.trim()) ? undefined : 'Enter a whole number.';
}

function deliveryLabel(mode: string) {
  return deliveryOptions.find((option) => option.value === mode)?.label ?? mode;
}

/** Display label for an authoritative state code; the code itself stays the filter key. */
function stateLabel(state: string) {
  const words = state.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Class administration: the authorized classes of the workspace for site leaders and
 * registrars, with views by status and program offering, seats from each Class's
 * registration projection, and a summary drawer. Learners browse classes as cards elsewhere.
 */

/** Detail reads in flight at once on the Class directory. */
const classReadConcurrency = 6;
export function ClassesPage() {
  const { context, configured, client: api } = useApiContext();
  const { scopeKey } = useSession();
  const [search] = useSearchParams();
  const deploymentFilter = search.get('deployment');
  // The view stays in the address, so it can be shared, saved and returned to.
  const [chosenView, setView] = useUrlText('view', 60);
  const view =
    chosenView || (deploymentFilter ? `deployment:${deploymentFilter}` : 'all');
  const [text, setText] = useState('');
  const [openId, setOpenId] = useState<string>();
  const [creating, setCreating] = useState(search.get('create') === '1');
  const query = useSdkQuery(
    `${scopeKey}:classes:${deploymentFilter || ''}`,
    async (signal) => {
      const listed = deploymentFilter
        ? { items: [{ id: deploymentFilter }], complete: true }
        : await iterateCollection(
            async (cursor) =>
              unwrap(
                await api.GET('/api/v1/deployments', {
                  signal,
                  params: {
                    query: { limit: 50, ...(cursor ? { cursor } : {}) },
                  },
                  headers: apiHeaders(context),
                }),
              ),
            { maxPages: 20, signal },
          );
      const deployments = await inBatches(
        listed.items,
        classReadConcurrency,
        async ({ id: deploymentId }) =>
          unwrap(
            await api.GET('/api/v1/deployments/{deploymentId}', {
              signal,
              params: { path: { deploymentId } },
              headers: apiHeaders(context),
            }),
          ),
      );
      return {
        complete: listed.complete,
        deployments,
        classes: deployments.flatMap((deployment) =>
          deployment.classes.map((item) => ({
            ...item,
            deploymentId: deployment.id,
            deploymentName: deployment.name,
            creditEligible: deployment.creditEligible,
          })),
        ),
      };
    },
  );
  const classes = query.data?.classes ?? [];
  useAddressNames(query.data?.classes);
  useAddressNames(query.data?.deployments);
  const classIds = classes.map((row) => row.id).join(',');
  // Seats come from each Class's registration projection. A Class the actor cannot read
  // registration for, or whose read fails, shows no enrollment rather than zero.
  const registrations = useSdkQuery(
    `${scopeKey}:classes:registrations:${classIds}`,
    async (signal) =>
      Object.fromEntries(
        await inBatches(classes, classReadConcurrency, async (row) => {
          try {
            return [
              row.id,
              unwrapOptional(
                await api.GET('/api/v1/classes/{classId}/registration', {
                  signal,
                  params: { path: { classId: row.id } },
                  headers: apiHeaders(context),
                }),
              ),
            ] as const;
          } catch {
            return [row.id, null] as const;
          }
        }),
      ),
  );
  const open = classes.find((row) => row.id === openId);
  const detail = useSdkQuery(
    `${scopeKey}:classes:summary:${openId || 'none'}`,
    async (signal) => {
      if (!openId) return null;
      const common = {
        signal,
        headers: apiHeaders(context),
      };
      const [schedule, roster] = await Promise.all([
        api.GET('/api/v1/classes/{classId}/schedule', {
          ...common,
          params: { path: { classId: openId }, query: { limit: 99 } },
        }),
        api.GET('/api/v1/classes/{classId}/roster', {
          ...common,
          params: { path: { classId: openId }, query: { limit: 4 } },
        }),
      ]);
      // Roster and schedule reads are narrower than the Class itself.
      return {
        schedule: unwrapOptional(schedule),
        roster: unwrapOptional(roster),
      };
    },
  );

  const [created, setCreated] = useState<string | null>(null);
  const [meets, setMeets] = useState(false);
  const create = useAdministrationForm({
    initial: {
      deploymentId: deploymentFilter || '',
      title: '',
      deliveryMode: 'onsite',
      capacity: '',
      // Dates are set on the class afterwards.
      sessionCount: '0',
      startsAt: '',
      endsAt: '',
    },
    draftKey: `${scopeKey}:${deploymentFilter || ''}`,
    validate: (draft) =>
      formErrors<typeof draft>({
        deploymentId: requiredError(draft.deploymentId),
        title: requiredError(draft.title.trim()),
        deliveryMode: requiredError(draft.deliveryMode),
        capacity: wholeNumberError(draft.capacity, false),
        sessionCount: wholeNumberError(draft.sessionCount, true),
        // A class that meets needs its first and last day.
        startsAt:
          draft.deliveryMode === 'self_paced'
            ? undefined
            : requiredError(draft.startsAt),
        endsAt:
          draft.deliveryMode === 'self_paced'
            ? undefined
            : requiredError(draft.endsAt),
      }),
    accepted: 'Class created.',
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await api.POST('/api/v1/classes', {
          headers: apiHeaders(context),
          body: {
            deploymentId: draft.deploymentId,
            title: draft.title,
            deliveryMode: draft.deliveryMode as DeliveryMode,
            capacity:
              Number(draft.capacity) > 0 ? Number(draft.capacity) : null,
            sessionCount: Number(draft.sessionCount),
            startsAt: draft.startsAt
              ? localDateTimeInstant(draft.startsAt)
              : null,
            endsAt: draft.endsAt ? localDateTimeInstant(draft.endsAt) : null,
            idempotencyKey,
          },
        }),
      ),
    onAccepted: (result) => {
      setCreated(result.classId);
      setMeets(result.deliveryMode !== 'self_paced');
    },
    refresh: [query.refetch],
  });

  type Row = (typeof classes)[number];
  const states = [...new Set(classes.map((row) => row.state))].sort();
  const deployments = query.data?.deployments ?? [];
  const inView = (row: Row, id: string) =>
    id === 'all' ||
    (id.startsWith('state:') && row.state === id.slice(6)) ||
    (id.startsWith('deployment:') && row.deploymentId === id.slice(11));
  const count = (id: string) => classes.filter((row) => inView(row, id)).length;
  const groups: RailNavigationGroup[] = [
    {
      id: 'views',
      items: [{ id: 'all', label: 'All classes', count: count('all') }],
    },
    ...(states.length
      ? [
          {
            id: 'states',
            title: 'Status',
            items: states.map((state) => ({
              id: `state:${state}`,
              label: stateLabel(state),
              count: count(`state:${state}`),
            })),
          },
        ]
      : []),
    ...(deployments.length
      ? [
          {
            id: 'deployments',
            title: 'Site programs',
            items: deployments.map((deployment) => ({
              id: `deployment:${deployment.id}`,
              label: deployment.name,
              count: count(`deployment:${deployment.id}`),
            })),
          },
        ]
      : []),
  ];
  const current = groups
    .flatMap((group) => group.items)
    .find((item) => item.id === view);
  const needle = text.trim().toLowerCase();
  const rows = classes.filter(
    (row) =>
      inView(row, current ? view : 'all') &&
      (!needle ||
        `${row.title} ${row.deploymentName}`.toLowerCase().includes(needle)),
  );
  const seats = registrations.data ?? {};
  const enrollmentOf = (id: string) => {
    const registration = seats[id];
    return registration
      ? {
          occupied: registration.occupied,
          capacity: registration.capacity,
        }
      : undefined;
  };
  const sessions = (detail.data?.schedule?.items ?? [])
    .map((item) => item.startsAt)
    .filter((value): value is string => !!value)
    .sort();
  const registration = open ? seats[open.id] : undefined;

  return (
    <ClassDirectoryView
      frameId="main-content"
      title="Class administration"
      subtitle="Credit and noncredit classes across your programs: who is enrolled and what is scheduled."
      actions={
        <>
          <SavedViews list="classes" />
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              void query.refetch();
              void registrations.refetch();
            }}
          >
            Refresh
          </Button>
        </>
      }
      query={text}
      onQueryChange={setText}
      searchLabel="Search classes"
      searchPlaceholder="Search classes or site programs"
      {...(configured && classes.length
        ? {
            navigation: (
              <RailNavigation
                label="Class views"
                groups={groups}
                current={current ? view : 'all'}
                onSelect={(id) => setView(id === 'all' ? '' : id)}
              />
            ),
            navigationSummary: current?.label ?? 'All classes',
          }
        : {})}
      {...(configured
        ? {
            summary:
              query.data?.complete === false
                ? `${classes.length} classes from the first 1,000 site programs; filter by site program to see the rest`
                : `${classes.length} classes`,
          }
        : {})}
      detailColumns={[
        'enrollment',
        'delivery',
        'sessions',
        'policy',
        'deployment',
      ]}
      onOpen={setOpenId}
      table={{
        label: 'Classes',
        caption: `${current?.label ?? 'All classes'}: ${rows.length}`,
        state: configured
          ? queryView(query, 'Loading classes...')
          : { kind: 'ready' },
        onRetry: () => void query.refetch(),
        ...(openId ? { currentKey: openId } : {}),
        rows: configured
          ? rows.map((row) => {
              const enrollment = enrollmentOf(row.id);
              return {
                id: row.id,
                name: row.title,
                detail: row.deploymentName,
                openAllowed: true,
                status: {
                  label: stateLabel(row.state),
                  tone: 'neutral' as const,
                },
                delivery: deliveryLabel(row.deliveryMode),
                sessions: String(row.sessionCount),
                capacity:
                  row.capacity == null ? 'Unbounded' : String(row.capacity),
                policy: row.creditEligible ? 'Credit eligible' : 'Noncredit',
                deployment: row.deploymentName,
                deploymentHref: deploymentRecordLink(row.deploymentId).href,
                ...(enrollment ? { enrollment } : {}),
              };
            })
          : [],
        empty: configured ? (
          <EmptyState
            title={
              classes.length ? 'No classes in this view' : 'No Classes in scope'
            }
            description={
              classes.length
                ? 'Choose another view or clear the search.'
                : 'Create a class in a site program, or switch to another workspace.'
            }
          />
        ) : (
          <EmptyState
            title="Sign in to continue"
            description="Your classes appear here once you sign in."
          />
        ),
      }}
      overlays={
        <Drawer
          title="Class summary"
          open={!!open}
          onClose={() => setOpenId(undefined)}
        >
          {open && (
            <QueryState
              state={queryView(detail, 'Loading class summary.')}
              onRetry={() => void detail.refetch()}
            >
              <ClassInspector
                headingLevel="h3"
                name={open.title}
                secondary={open.deploymentName}
                status={{ label: stateLabel(open.state), tone: 'neutral' }}
                actions={[
                  {
                    id: 'message',
                    label: 'Message learners',
                    icon: 'communication',
                    href: `/messages?classId=${encodeURIComponent(open.id)}`,
                  },
                  {
                    id: 'enroll',
                    label: 'Enroll learners',
                    icon: 'people',
                    href: `/enrollments?classId=${encodeURIComponent(open.id)}`,
                  },
                ]}
                facts={[
                  {
                    label: 'Delivery',
                    value: deliveryLabel(open.deliveryMode),
                  },
                  { label: 'Sessions', value: String(open.sessionCount) },
                  ...(sessions.length
                    ? [
                        {
                          label: 'First session',
                          value: formatDate(sessions[0]),
                        },
                        {
                          label: 'Last session',
                          value: formatDate(sessions[sessions.length - 1]),
                        },
                      ]
                    : []),
                  ...(registration?.windowState
                    ? [
                        {
                          label: 'Registration',
                          value: stateLabel(registration.windowState),
                        },
                      ]
                    : []),
                  {
                    label: 'Policy',
                    value: open.creditEligible
                      ? 'Credit eligible'
                      : 'Noncredit',
                  },
                ]}
                {...(registration
                  ? {
                      enrollment: {
                        occupied: registration.occupied,
                        capacity: registration.capacity,
                      },
                    }
                  : {})}
                {...(detail.data?.roster
                  ? {
                      roster: {
                        people: detail.data.roster.items.map((person) => ({
                          id: person.id,
                          name: `${person.givenName} ${person.familyName}`,
                          detail: stateLabel(person.creditMode),
                        })),
                        href: recordPath({ kind: 'class', classId: open.id }),
                      },
                    }
                  : {})}
                recordHref={recordPath({ kind: 'class', classId: open.id })}
              />
            </QueryState>
          )}
        </Drawer>
      }
      {...(configured && query.data
        ? {
            create: {
              ...create,
              presentation: 'drawer' as const,
              open: creating,
              onOpenChange: setCreating,
              deploymentControl: (
                <ScopeSelector
                  id="class-deployment"
                  disabled={create.command.kind === 'pending'}
                  value={create.draft.deploymentId}
                  onChange={(deploymentId) =>
                    create.onDraftChange({ ...create.draft, deploymentId })
                  }
                  organizationId={context.organizationId ?? ''}
                  scopeKind="deployment"
                  required
                />
              ),
              deliveryOptions,
              onDraftChange: (draft) => {
                setCreated(null);
                create.onDraftChange(draft);
              },
              ...(created
                ? {
                    nextActions: [
                      {
                        href: recordPath({ kind: 'class', classId: created }),
                        label: 'Open the new class',
                      },
                      ...(!meets
                        ? []
                        : [
                            {
                              href: `${recordPath({ kind: 'class', classId: created })}?tab=dates`,
                              label: 'Set up its dates',
                            },
                          ]),
                      {
                        href: `/enrollments?classId=${encodeURIComponent(created)}`,
                        label: 'Enroll learners',
                      },
                    ],
                  }
                : {}),
            },
          }
        : {})}
    />
  );
}
