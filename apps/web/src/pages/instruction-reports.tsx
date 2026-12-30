import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDate, formatDateTime, viewerTimeZone } from '../lib/format.js';
import { type QueryViewState } from '@becomuna/brentwood';
import {
  FacilitatorPeriodSummaryPage as FacilitatorPeriodSummaryView,
  InstructorReviewPage as InstructorReviewView,
  type ClassroomEvidenceOutcome,
} from '@becomuna/brentwood/pages';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { createApi, unwrap } from '../lib/api.js';
import {
  classroomEvidencePeriod,
  classroomEvidenceSessions,
  classroomRunEvidence,
} from '../lib/classroom-evidence.js';
import {
  completeUnique,
  recordedInterval,
  reviewStage,
  sessionPeriod,
  submissionReviewCounts,
} from '../lib/instruction-reporting.js';
import { queryView } from '../lib/page-state.js';
import { personalCalendarMonth } from '../lib/personal-calendar.js';
import { useOptionalSdkQuery, useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';

type TeachingClass =
  paths['/api/v1/teaching-classes']['get']['responses'][200]['content']['application/json']['items'][number];
type Submission =
  paths['/api/v1/classes/{classId}/submissions']['get']['responses'][200]['content']['application/json']['items'][number];
type Session =
  paths['/api/v1/facilitated-sessions']['get']['responses'][200]['content']['application/json']['items'][number];

type EvidenceRow = {
  session: Session;
  counts: ReturnType<typeof classroomRunEvidence>;
  status: string;
};

const MAX_SESSIONS = 100;
const sourceUnavailable = 'Source unavailable.';

/** A source read is shown only once it settles; a refresh withholds derived evidence. */
function settled<T>(query: { loading: boolean; error: unknown; data: T }) {
  return query.loading || query.error ? undefined : query.data;
}

export function InstructorReviewReport() {
  const { client, headers, scopeKey } = useScopedSdk();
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
  const data = settled(query);
  const classes = [
    ...new Map((data?.items ?? []).map((row) => [row.id, row])).values(),
  ];
  const selected = classId
    ? classes.find((row) => row.id === classId)
    : data?.complete && classes.length === 1
      ? classes[0]
      : undefined;
  const review = useOptionalSdkQuery(
    Boolean(selected),
    `${scopeKey}:report:submission-review:${selected?.id ?? ''}`,
    async (signal) => {
      const result = await iterateCollection<Submission>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/classes/{classId}/submissions', {
              headers,
              signal,
              params: {
                path: { classId: selected?.id ?? '' },
                query: { limit: 99, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { signal, maxPages: 10 },
      );
      return { ...result, readAt: new Date().toISOString() };
    },
  );
  const reviewData = settled(review);
  const summary = reviewData
    ? submissionReviewCounts(reviewData.items, reviewData.complete)
    : null;
  return (
    <InstructorReviewView
      classes={queryView(
        { ...query, data },
        'Loading assigned Classes.',
        sourceUnavailable,
      )}
      classItems={classes.map((row) => ({
        id: row.id,
        title: row.title,
        href: `/reports/instructor-review?classId=${row.id}`,
        selected: selected?.id === row.id,
      }))}
      onRetryClasses={() => void query.refetch()}
      classesIncomplete={
        data !== undefined && !completeUnique(data.items, data.complete)
      }
      requestedClassUnavailable={Boolean(classId && data && !selected)}
      {...(selected
        ? {
            review: {
              classId: selected.id,
              submissions: queryView(
                { ...review, data: reviewData },
                'Loading submission evidence.',
                sourceUnavailable,
              ),
              onRefresh: () => void review.refetch(),
              ...(summary
                ? {
                    summary: {
                      total: summary.total,
                      points: summary.points,
                      measure: {
                        id: 'instruction.submission-review-head',
                        definition:
                          'Submission records by current evaluation head release status.',
                        unit: 'count' as const,
                        population:
                          'Returned submission records for the selected assigned Class',
                        aggregation:
                          'One record per submission ID; latest revision from source',
                        scope: selected.title,
                        period: 'Current projection, not a historical period',
                        timeBasis:
                          'Current evaluation head; read time does not establish freshness',
                        asOf: reviewData?.readAt ?? 'Unavailable',
                        source: 'GET /api/v1/classes/{classId}/submissions',
                        verification:
                          'Canonical current source read, not a certified observation',
                        missingValues:
                          'Counts withheld when read is incomplete or duplicates occur.',
                      },
                    },
                  }
                : {}),
              summaryUnavailable: Boolean(reviewData && !summary),
              rows: [
                ...new Map(
                  (reviewData?.items ?? []).map((row) => [row.id, row]),
                ).values(),
              ].map((row) => ({
                id: row.id,
                learner: `${row.givenName} ${row.familyName}`,
                state: row.state,
                stage: reviewStage(row),
                revision: row.revision,
                released: row.releasedAt ?? 'Not recorded',
              })),
              assignmentsHref: `/teaching/classes/${selected.id}?view=assignments`,
            },
          }
        : {})}
    />
  );
}

type ClassroomSelection = { start: string; site: string };

/** Classroom Connect evidence controls, kept for the workspace they were chosen in. */
function useClassroomEvidence(
  scopeKey: string,
  sessions: Session[] | undefined,
  complete: boolean,
) {
  const { context, headers } = useScopedSdk();
  const client = useMemo(() => createApi(context), [context]);
  const initial = {
    scope: scopeKey,
    start: '',
    site: '',
    selection: undefined as ClassroomSelection | undefined,
  };
  const [stored, setStored] = useState(initial);
  const state = stored.scope === scopeKey ? stored : initial;
  const { selection } = state;
  const selected =
    sessions && selection
      ? classroomEvidenceSessions(
          sessions,
          complete,
          selection.start,
          selection.site,
        )
      : null;
  const period = selection ? classroomEvidencePeriod(selection.start) : null;
  const evidence = Boolean(
    sessions &&
    complete &&
    selection &&
    period &&
    selected &&
    selected.length <= MAX_SESSIONS,
  );
  const query = useOptionalSdkQuery(
    evidence,
    scopeKey +
      ':classroom-evidence:' +
      (period?.startsAt ?? '') +
      ':' +
      (period?.endsAt ?? ''),
    async (signal) => {
      const rows: EvidenceRow[] = [];
      const runs = selected ?? [];
      for (let offset = 0; offset < runs.length; offset += 4) {
        signal.throwIfAborted();
        const batch = await Promise.all(
          runs.slice(offset, offset + 4).map(async (session) => {
            if (!session.runId) {
              return { session, counts: null, status: 'No recorded run' };
            }
            try {
              const classroom = unwrap(
                await client.GET('/api/v1/class-runs/{runId}/classroom', {
                  headers,
                  signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
                  params: { path: { runId: session.runId } },
                }),
              );
              const counts = classroomRunEvidence(session, classroom);
              return {
                session,
                counts,
                status: counts ? 'Source read' : 'Incomplete or unavailable',
              };
            } catch {
              signal.throwIfAborted();
              return { session, counts: null, status: 'Source unavailable' };
            }
          }),
        );
        rows.push(...batch);
      }
      return { rows, readAt: new Date().toISOString() };
    },
  );
  if (!sessions) return undefined;
  const data = settled(query);
  const runs: QueryViewState = query.error
    ? { kind: 'error', message: 'Classroom evidence unavailable.' }
    : queryView({ ...query, data }, 'Loading run evidence.');
  const outcome: ClassroomEvidenceOutcome | undefined = !complete
    ? { kind: 'incomplete' }
    : selection && !selected
      ? { kind: 'inconsistent' }
      : selected && selected.length > MAX_SESSIONS
        ? { kind: 'too-many' }
        : selected && selection && period
          ? {
              kind: 'evidence',
              periodStart: formatDate(period.startsAt),
              periodEnd: formatDate(period.endsAt),
              ...(data
                ? {
                    coverage: {
                      readAt: formatDateTime(data.readAt),
                      readable: data.rows.filter((row) => row.counts !== null)
                        .length,
                      total: data.rows.length,
                    },
                  }
                : {}),
              runs,
              rows: (data?.rows ?? []).map((row) => ({
                id: row.session.id,
                title: row.session.title,
                href: recordPath({
                  kind: 'session',
                  occurrenceId: row.session.id,
                }),
                scheduledStart: formatDateTime(row.session.startsAt),
                releases: row.counts?.releases ?? 'Unavailable',
                closed: row.counts?.closed ?? 'Unavailable',
                responses:
                  row.counts?.participantActivityResponses ?? 'Unavailable',
                coverage: row.status,
              })),
              onRefresh: () => void query.refetch(),
            }
          : undefined;
  return {
    draft: { start: state.start, site: state.site },
    onDraftChange: (draft: ClassroomSelection) =>
      setStored({ scope: scopeKey, ...draft, selection: undefined }),
    siteOptions: [
      ...new Set(sessions.flatMap((row) => (row.siteId ? [row.siteId] : []))),
    ]
      .sort()
      .map((id) => ({ value: id, label: id })),
    canLoad: complete && Boolean(classroomEvidencePeriod(state.start)),
    onLoad: () =>
      setStored({
        ...state,
        selection: { start: state.start, site: state.site },
      }),
    ...(outcome ? { outcome } : {}),
  };
}

export function FacilitatorPeriodReport() {
  const { client, headers, scopeKey, session } = useScopedSdk();
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [compare, setCompare] = useState(false);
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
  const data = settled(query);
  const classroomEvidence = useClassroomEvidence(
    scopeKey,
    data?.items,
    data?.complete ?? false,
  );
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
    setMonth((value) => {
      const next = new Date(value.year, value.month + amount, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  }

  return (
    <FacilitatorPeriodSummaryView
      periodLabel={range.label}
      onPreviousMonth={() => moveMonth(-1)}
      onNextMonth={() => moveMonth(1)}
      compare={compare}
      onCompareChange={setCompare}
      sessions={queryView(
        { ...query, data },
        'Loading assigned sessions.',
        sourceUnavailable,
      )}
      onRefresh={() => void query.refetch()}
      {...(current
        ? {
            summary: {
              total: current.total,
              points: current.points,
              measure,
              ...(prior
                ? {
                    prior: {
                      label: priorRange.label,
                      total: prior.total,
                      points: prior.points,
                    },
                  }
                : {}),
            },
          }
        : {})}
      summaryUnavailable={Boolean(data && !current)}
      rows={(current?.items ?? []).map((row) => ({
        id: row.id,
        title: row.title,
        href: recordPath({ kind: 'session', occurrenceId: row.id }),
        state: row.state,
        scheduledStart: formatDateTime(row.startsAt),
        evidence: recordedInterval(row),
      }))}
      sourceReportHref="/reports/facilitated-sessions"
      {...(classroomEvidence ? { classroomEvidence } : {})}
    />
  );
}
