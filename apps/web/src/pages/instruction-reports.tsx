import { formatDateTime, viewerTimeZone } from '../lib/format.js';
import {
  Button,
  DirectoryTable,
  EmptyState,
  QueryState,
  ReportChart,
  StatCard,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ClassroomEvidenceReport } from '../components/classroom-evidence-report.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import {
  completeUnique,
  recordedInterval,
  reviewStage,
  sessionPeriod,
  submissionReviewCounts,
} from '../lib/instruction-reporting.js';
import { personalCalendarMonth } from '../lib/personal-calendar.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type TeachingClass =
  paths['/api/v1/teaching-classes']['get']['responses'][200]['content']['application/json']['items'][number];
type Submission =
  paths['/api/v1/classes/{classId}/submissions']['get']['responses'][200]['content']['application/json']['items'][number];
type Session =
  paths['/api/v1/facilitated-sessions']['get']['responses'][200]['content']['application/json']['items'][number];

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Source unavailable.';
}

function SubmissionReview({ klass }: { klass: TeachingClass }) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const query = useSdkQuery(
    `${scopeKey}:report:submission-review:${klass.id}`,
    async (signal) => {
      const result = await iterateCollection<Submission>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/classes/{classId}/submissions', {
              headers,
              signal,
              params: {
                path: { classId: klass.id },
                query: { limit: 99, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { signal, maxPages: 10 },
      );
      return { ...result, readAt: new Date().toISOString() };
    },
  );
  const [focus, setFocus] = useState<string | null>(null);
  const data = query.loading || query.error ? undefined : query.data;
  const summary = data
    ? submissionReviewCounts(data.items, data.complete)
    : null;
  const rows = [
    ...new Map((data?.items ?? []).map((row) => [row.id, row])).values(),
  ];
  const selected = summary?.points.some((point) => point.id === focus)
    ? focus
    : null;
  const measure = {
    id: 'instruction.submission-review-head',
    definition: 'Submission records by current evaluation head release status.',
    unit: 'count' as const,
    population: 'Returned submission records for the selected assigned Class',
    aggregation: 'One record per submission ID; latest revision from source',
    scope: klass.title,
    period: 'Current projection, not a historical period',
    timeBasis:
      'Current evaluation head; read time does not establish freshness',
    asOf: data?.readAt ?? 'Unavailable',
    source: 'GET /api/v1/classes/{classId}/submissions',
    verification: 'Canonical current source read, not a certified observation',
    missingValues:
      'Counts withheld when read is incomplete or duplicates occur.',
  };
  return (
    <WorkspacePanel title="Submission review and release evidence">
      <p>
        Review current evaluation heads for this Class. These are submissions,
        not all assignment recipients. An unreleased head does not prove that a
        learner has never received a grade.
      </p>
      {data && !summary ? (
        <WorkspaceNotice tone="attention">
          Source coverage is incomplete or inconsistent. Summary counts are
          unavailable; returned evidence remains visible.
        </WorkspaceNotice>
      ) : null}
      {summary ? (
        <>
          <StatCard
            label="Submission records"
            value={summary.total}
            measureContext={measure}
          />
          <ReportChart
            spec={{
              kind: 'comparison',
              title: 'Evaluation review stages',
              description:
                'Mutually exclusive current evaluation head classifications.',
              valueLabel: 'Submissions',
              format: 'count',
              points: summary.points,
            }}
            measureContext={measure}
            interaction={{ selectedId: selected, onSelectionChange: setFocus }}
          />
        </>
      ) : null}
      <DirectoryTable
        label="Submission review evidence"
        caption="Current submission and evaluation revision evidence; no learner ranking."
        rows={rows.filter((row) => !selected || reviewStage(row) === selected)}
        rowKey={(row) => row.id}
        columns={[
          {
            id: 'learner',
            title: 'Learner',
            render: (row) => `${row.givenName} ${row.familyName}`,
          },
          {
            id: 'state',
            title: 'Submission state',
            render: (row) => row.state,
          },
          { id: 'stage', title: 'Evaluation head', render: reviewStage },
          {
            id: 'revision',
            title: 'Submission revision',
            render: (row) => row.revision,
          },
          {
            id: 'release',
            title: 'Head released',
            render: (row) => row.releasedAt ?? 'Not recorded',
          },
        ]}
        loading={query.loading ? 'Loading submission evidence.' : false}
        {...(query.error ? { error: errorMessage(query.error) } : {})}
        onRetry={() => void query.refetch()}
        empty={<EmptyState title="No matching submission records" />}
      />
      <div className="action-row">
        <Button
          type="button"
          variant="outline"
          onClick={() => void query.refetch()}
        >
          Refresh
        </Button>
        <Link to={`/teaching/classes/${klass.id}?view=assignments`}>
          Open assignment review workspace
        </Link>
      </div>
    </WorkspacePanel>
  );
}

export function InstructorReviewReport() {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [params] = useSearchParams();
  const classId = params.get('classId');
  const query = useSdkQuery(`${scopeKey}:report:teacher-classes`, (signal) =>
    iterateCollection<TeachingClass>(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/teaching-classes', {
            headers,
            signal,
            params: { query: { limit: 99, ...(cursor ? { cursor } : {}) } },
          }),
        ),
      { signal, maxPages: 5 },
    ),
  );
  const data = query.loading || query.error ? undefined : query.data;
  const classes = [
    ...new Map((data?.items ?? []).map((row) => [row.id, row])).values(),
  ];
  const selected = classId
    ? classes.find((row) => row.id === classId)
    : data?.complete && classes.length === 1
      ? classes[0]
      : undefined;
  return (
    <>
      <WorkspacePanel title="Select an assigned teaching Class">
        <QueryState
          loading={query.loading ? 'Loading assigned Classes.' : undefined}
          error={query.error ? errorMessage(query.error) : undefined}
          onRetry={() => void query.refetch()}
          isEmpty={data?.complete === true && classes.length === 0}
          empty={<EmptyState title="No assigned Classes" />}
        >
          <ul className="workspace-list">
            {classes.map((row) => (
              <li key={row.id}>
                <Link to={`/reports/instructor-review?classId=${row.id}`}>
                  {row.title}
                </Link>
                {selected?.id === row.id ? <small>Selected</small> : null}
              </li>
            ))}
          </ul>
        </QueryState>
        {data && !completeUnique(data.items, data.complete) ? (
          <WorkspaceNotice tone="attention">
            Additional Classes may exist or the collection changed during read.
          </WorkspaceNotice>
        ) : null}
      </WorkspacePanel>
      {selected ? (
        <SubmissionReview key={`${scopeKey}:${selected.id}`} klass={selected} />
      ) : classId && data ? (
        <WorkspaceNotice tone="info">
          The requested Class is not in the returned authorized teaching list.
        </WorkspaceNotice>
      ) : null}
    </>
  );
}

export function FacilitatorPeriodReport() {
  const { context } = useApiContext();
  const { headers, scopeKey, session } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [compare, setCompare] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);
  const range = personalCalendarMonth(month.year, month.month);
  const priorRange = personalCalendarMonth(month.year, month.month - 1);
  const timezone = viewerTimeZone();
  const query = useSdkQuery(
    `${scopeKey}:report:facilitation-period`,
    async (signal) => {
      const result = await iterateCollection<Session>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/facilitated-sessions', {
              headers,
              signal,
              params: { query: { limit: 99, ...(cursor ? { cursor } : {}) } },
            }),
          ),
        { signal, maxPages: 10 },
      );
      return { ...result, readAt: new Date().toISOString() };
    },
  );
  const data = query.loading || query.error ? undefined : query.data;
  const current = data
    ? sessionPeriod(data.items, data.complete, range.startsAt, range.endsAt)
    : null;
  const prior =
    data && compare
      ? sessionPeriod(
          data.items,
          data.complete,
          priorRange.startsAt,
          priorRange.endsAt,
        )
      : null;
  const measure = {
    id: 'instruction.facilitated-session-occurrences',
    definition:
      'Assigned session occurrences whose scheduled start falls within the month.',
    unit: 'count' as const,
    population:
      'Sessions assigned to the current facilitator in the active workspace',
    aggregation: 'Distinct session IDs; complete current projection required',
    scope: session?.workspace.organizationName ?? 'Active workspace',
    period: range.label,
    timeBasis: `Scheduled start in ${timezone}; end exclusive`,
    asOf: data?.readAt ?? 'Unavailable',
    source: 'GET /api/v1/facilitated-sessions',
    verification:
      'Current assigned session projection; not verified attendance or staff hours',
    missingValues:
      'Incomplete, duplicate or invalid source dates withhold period counts.',
    ...(compare
      ? {
          comparison:
            'Previous month from the same current assignment projection',
        }
      : {}),
  };

  function moveMonth(amount: number) {
    setFocus(null);
    setMonth((value) => {
      const next = new Date(value.year, value.month + amount, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  }

  const selected = current?.points.some((point) => point.id === focus)
    ? focus
    : null;
  return (
    <>
      <WorkspacePanel title="My monthly facilitated session evidence">
        <div className="action-row" role="group" aria-label="Reporting month">
          <Button type="button" variant="outline" onClick={() => moveMonth(-1)}>
            Previous month
          </Button>
          <strong>{range.label}</strong>
          <Button type="button" variant="outline" onClick={() => moveMonth(1)}>
            Next month
          </Button>
          <Button
            type="button"
            variant={compare ? 'secondary' : 'outline'}
            aria-pressed={compare}
            onClick={() => setCompare(!compare)}
          >
            Compare previous month
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => void query.refetch()}
          >
            Refresh
          </Button>
        </div>
        <p>
          Month membership uses scheduled start, not actual delivery time.
          Actual timestamp presence is evidence only, not proof of attendance,
          completion, or individual facilitator working hours.
        </p>
        {data && !current ? (
          <WorkspaceNotice tone="attention">
            The assigned-session read is incomplete or inconsistent. Period
            analysis is unavailable.
          </WorkspaceNotice>
        ) : null}
        {current ? (
          <>
            <StatCard
              label="Assigned session occurrences"
              value={current.total}
              measureContext={measure}
              {...(prior
                ? {
                    comparison: {
                      current: current.total,
                      prior: prior.total,
                      basis: priorRange.label,
                      format: 'count' as const,
                    },
                  }
                : {})}
            />
            <ReportChart
              spec={{
                kind: 'comparison',
                title: 'Actual timestamp evidence',
                description:
                  'Assigned occurrences classified by recorded actual start and end.',
                valueLabel: 'Sessions',
                format: 'count',
                points: current.points,
                ...(prior
                  ? {
                      comparisonSeries: [
                        {
                          id: 'prior',
                          label: priorRange.label,
                          points: prior.points,
                        },
                      ],
                    }
                  : {}),
              }}
              measureContext={{
                ...measure,
                id: 'instruction.session-timestamp-coverage',
                definition:
                  'Count of assigned sessions by actual timestamp completeness.',
              }}
              interaction={{
                selectedId: selected,
                onSelectionChange: setFocus,
              }}
            />
          </>
        ) : null}
        <DirectoryTable
          label="Assigned session evidence"
          caption="Only sessions in the validated selected month. Open the source report for unfiltered evidence."
          rows={(current?.items ?? []).filter(
            (row) => !selected || recordedInterval(row) === selected,
          )}
          rowKey={(row) => row.id}
          columns={[
            {
              id: 'title',
              title: 'Session',
              render: (row) => (
                <Link to={`/sessions/${row.id}`}>{row.title}</Link>
              ),
            },
            { id: 'state', title: 'State', render: (row) => row.state },
            {
              id: 'start',
              title: 'Scheduled start',
              render: (row) => formatDateTime(row.startsAt),
            },
            {
              id: 'evidence',
              title: 'Actual timestamp evidence',
              render: recordedInterval,
            },
          ]}
          loading={query.loading ? 'Loading assigned sessions.' : false}
          {...(query.error ? { error: errorMessage(query.error) } : {})}
          onRetry={() => void query.refetch()}
          empty={
            <EmptyState
              title={
                current ? 'No matching sessions' : 'Period evidence unavailable'
              }
            />
          }
        />
        <Link to="/reports/facilitated-sessions">
          Open assigned session source report
        </Link>
      </WorkspacePanel>
      {data && (
        <ClassroomEvidenceReport
          key={scopeKey}
          sessions={data.items}
          complete={data.complete}
        />
      )}
    </>
  );
}
