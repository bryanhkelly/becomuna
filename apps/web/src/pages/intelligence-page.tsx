import { formatDateTime } from '../lib/format.js';
import {
  Button,
  DirectoryTable,
  EmptyState,
  FilterBar,
  PageFrame,
  PageHeader,
  QueryState,
  RecordFacts,
  ReportChart,
  StatCard,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { Link, NavLink, useParams, useSearchParams } from 'react-router-dom';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { collectLearningClasses } from '../lib/learner-data.js';
import {
  currentAttendance,
  representedRecords,
} from '../lib/learner-records.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import {
  primaryReportingDomains,
  relevantReports,
  reportingDomains,
  reportingLevel,
  type ReportDefinition,
  type LiveReader,
} from '../lib/reporting-catalog.js';
import {
  classProgressContexts,
  progressMeasureValues,
} from '../lib/reporting-measures.js';
import { useSession } from '../lib/session.js';
import {
  FacilitatorPeriodReport,
  InstructorReviewReport,
} from './instruction-reports.js';
import { ExecutiveScorecard } from './executive-scorecard.js';
import { PersonalPeriodReport } from './personal-period-report.js';

type Row = {
  id: string;
  title: string;
  state: string;
  detail: string;
  href?: string;
};

type Result = { items: Row[]; nextCursor: string | null };

function ReportingNavigation() {
  return (
    <nav className="action-row" aria-label="Reporting navigation">
      <NavLink to="/intelligence" end>
        My intelligence
      </NavLink>
      <NavLink to="/reports">My reports</NavLink>
    </nav>
  );
}

function ReportCards({ reports }: { reports: readonly ReportDefinition[] }) {
  return (
    <div className="dashboard-grid">
      {reports.map((report) => (
        <WorkspacePanel
          key={report.key}
          title={report.title}
          description={report.description}
        >
          <p>
            {report.key === 'executive-scorecard'
              ? 'Governed scorecard'
              : report.reader
                ? 'Connected source'
                : 'Governed service pending'}
          </p>
          <Button asChild variant="outline">
            <Link to={`/reports/${report.key}`}>
              {report.reader || report.key === 'executive-scorecard'
                ? 'Open report'
                : 'View report definition'}
            </Link>
          </Button>
        </WorkspacePanel>
      ))}
    </div>
  );
}

function ReportingHome({ catalog = false }: { catalog?: boolean }) {
  const { session, operationId } = useSession();
  const { domain } = useParams();
  const [search, setSearch] = useState('');
  const [availability, setAvailability] = useState<'all' | 'connected'>('all');
  if (!session) return null;
  const reports = relevantReports(session);
  const selectedDomain = reportingDomains.find((item) => item.key === domain);
  const priorities = primaryReportingDomains(session);
  const availableDomains = reportingDomains
    .filter((item) => reports.some((report) => report.domain === item.key))
    .sort((a, b) => {
      const rank = (key: (typeof a)['key']) => {
        const index = priorities.indexOf(key);
        return index < 0 ? priorities.length : index;
      };
      return rank(a.key) - rank(b.key);
    });
  const filtered = reports.filter(
    (report) =>
      (!domain || report.domain === domain) &&
      (!catalog ||
        availability === 'all' ||
        Boolean(report.reader) ||
        report.key === 'executive-scorecard') &&
      (report.title + ' ' + report.description)
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const connected = filtered.filter(
    (report) =>
      (report.reader || report.key === 'executive-scorecard') &&
      (priorities[0] === 'personal' || report.domain !== priorities[0]),
  );
  const level = reportingLevel(session);
  const hasProgress = reports.some((report) => report.reader === 'progress');
  const scope = [
    session.workspace.organizationName,
    session.workspace.operationName ||
      (operationId ? 'Selected operation' : ''),
    session.workspace.siteName,
  ]
    .filter(Boolean)
    .join(' / ');
  return (
    <PageFrame id="main-content" width="dashboard" tabIndex={-1}>
      <PageHeader
        eyebrow={level}
        title={
          catalog ? 'My reports' : (selectedDomain?.title ?? 'My intelligence')
        }
        subtitle={scope || 'Current account context'}
      />
      <ReportingNavigation />
      <WorkspacePanel
        title="Reporting context"
        description="Your available reporting experiences follow the current account and workspace."
      >
        <p>
          Represented person: {session.context.givenName}{' '}
          {session.context.familyName}
        </p>
        <p>Roles: {session.workspace.roles.join(', ') || 'Personal account'}</p>
        <p>
          Change your account or workspace using the existing context switcher.
          Reporting access is always rechecked by the source API.
        </p>
      </WorkspacePanel>
      <nav className="action-row" aria-label="Intelligence domains">
        <NavLink to="/intelligence" end>
          Overview
        </NavLink>
        {availableDomains.map((item) => (
          <NavLink key={item.key} to={`/intelligence/${item.key}`}>
            {item.title}
          </NavLink>
        ))}
      </nav>
      {domain && !availableDomains.some((item) => item.key === domain) ? (
        <EmptyState
          title="Domain unavailable"
          description="This domain is not relevant to the active reporting context."
        />
      ) : (
        <>
          {catalog ? (
            <FilterBar
              label="Report catalog"
              query={search}
              onQueryChange={setSearch}
              searchLabel="Find a report"
              searchPlaceholder="Search report titles and descriptions"
              filters={
                <div
                  className="action-row"
                  role="group"
                  aria-label="Report availability"
                >
                  <Button
                    type="button"
                    variant={availability === 'all' ? 'secondary' : 'outline'}
                    aria-pressed={availability === 'all'}
                    onClick={() => setAvailability('all')}
                  >
                    All definitions
                  </Button>
                  <Button
                    type="button"
                    variant={
                      availability === 'connected' ? 'secondary' : 'outline'
                    }
                    aria-pressed={availability === 'connected'}
                    onClick={() => setAvailability('connected')}
                  >
                    Connected reports
                  </Button>
                </div>
              }
            />
          ) : null}
          {!catalog && !domain ? (
            <>
              {hasProgress && priorities[0] === 'learning' ? (
                <ClassReport reader="progress" reportKey="learning-progress" />
              ) : null}
              {priorities[0] === 'instruction' &&
              reports.some(
                (report) => report.reader === 'facilitator-period',
              ) ? (
                <FacilitatorPeriodReport />
              ) : null}
              {priorities[0] === 'instruction' &&
              reports.some(
                (report) => report.reader === 'instructor-review',
              ) ? (
                <InstructorReviewReport />
              ) : null}
              {priorities[0] && priorities[0] !== 'personal' ? (
                <WorkspacePanel
                  title="Priority insights"
                  description="Relevant to your current responsibilities; availability is shown on each report."
                >
                  <ReportCards
                    reports={filtered.filter(
                      (report) => report.domain === priorities[0],
                    )}
                  />
                </WorkspacePanel>
              ) : null}
              <WorkspacePanel
                title="Ready to use"
                description="Reports connected to canonical source reads."
              >
                {connected.length ? (
                  <ReportCards reports={connected} />
                ) : (
                  <EmptyState title="No connected reports for this context yet" />
                )}
              </WorkspacePanel>
              <WorkspacePanel
                title="Intelligence domains"
                description="Governed analytics will appear here as the reporting service is released."
              >
                <div className="action-row">
                  {availableDomains.map((item) => (
                    <Button key={item.key} asChild variant="outline">
                      <Link to={`/intelligence/${item.key}`}>{item.title}</Link>
                    </Button>
                  ))}
                </div>
              </WorkspacePanel>
            </>
          ) : filtered.length ? (
            <ReportCards reports={filtered} />
          ) : (
            <EmptyState title="No matching reports" />
          )}
        </>
      )}
    </PageFrame>
  );
}

export function IntelligencePage() {
  return <ReportingHome />;
}

export function ReportCenterPage() {
  return <ReportingHome catalog />;
}

function timestamp(value: string | null): string {
  return value ? formatDateTime(value) : 'Not recorded';
}

type ClassReader = 'progress' | 'assignments' | 'grades';

function SourceReport({
  reader,
  classId,
}: {
  reader: Exclude<
    LiveReader,
    'progress' | 'calendar-period' | 'instructor-review' | 'facilitator-period'
  >;
  classId?: string;
}) {
  const { context } = useApiContext();
  const { session, headers, scopeKey, operationId } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors[cursors.length - 1];
  const query = useSdkQuery(
    `${scopeKey}:report:${reader}:${classId ?? ''}:${operationId}:${cursor ?? 'first'}`,
    async (signal): Promise<Result> => {
      const params = { query: { limit: 25, ...(cursor ? { cursor } : {}) } };
      const learnerId = session?.context.representedPersonId;
      const caps = session?.workspace.capabilities ?? [];
      if (
        ['assignments', 'grades', 'attendance-records', 'transcripts'].includes(
          reader,
        ) &&
        (!learnerId ||
          (isPersonalContext(session) && !caps.includes('read_learner')))
      ) {
        throw new Error(
          'Select the learner account context to view this report.',
        );
      }
      switch (reader) {
        case 'assignments': {
          if (!classId) throw new Error('Select an authorized Class.');
          const result = unwrap(
            await client.GET('/api/v1/classes/{classId}/assignments', {
              headers,
              signal,
              params: { ...params, path: { classId } },
            }),
          );
          return {
            nextCursor: result.nextCursor,
            items: result.items.map((row) => ({
              id: row.id,
              title: row.title,
              state: 'Published',
              detail: row.dueAt ? timestamp(row.dueAt) : 'No due date',
            })),
          };
        }
        case 'grades': {
          if (!classId || !learnerId)
            throw new Error('Select an authorized learner and Class.');
          const result = unwrap(
            await client.GET(
              '/api/v1/learners/{learnerId}/classes/{classId}/gradebook',
              {
                headers,
                signal,
                params: { ...params, path: { learnerId, classId } },
              },
            ),
          );
          return {
            nextCursor: result.nextCursor,
            items: result.items
              .filter((row) => row.releasedAt)
              .map((row) => ({
                id: row.id,
                title: row.title,
                state: 'Released',
                detail: `${row.points ?? 'Not scored'} / ${row.maxPoints ?? 'Not specified'} · ${timestamp(row.releasedAt)}${row.feedback ? ' · ' + row.feedback : ''}`,
              })),
          };
        }
        case 'attendance-records': {
          if (!operationId || !learnerId)
            throw new Error('Select an authorized operation and learner.');
          const result = unwrap(
            await client.GET('/api/v1/daily-attendance', {
              headers,
              signal,
              params: { query: { ...params.query, operationId } },
            }),
          );
          return {
            nextCursor: result.nextCursor,
            items: currentAttendance(result.items, learnerId).map((row) => ({
              id: row.id,
              title: row.attendanceDate,
              state: row.state,
              detail: row.supersedesId ? 'Corrected record' : 'Current record',
            })),
          };
        }
        case 'transcripts': {
          if (!operationId || !learnerId)
            throw new Error('Select an authorized operation and learner.');
          const result = unwrap(
            await client.GET('/api/v1/academic-transcripts', {
              headers,
              signal,
              params: { query: { ...params.query, operationId } },
            }),
          );
          return {
            nextCursor: result.nextCursor,
            items: representedRecords(result.items, learnerId)
              .filter((row) => row.issuedAt)
              .map((row) => ({
                id: row.id,
                title: 'Official transcript',
                state: row.supersedesId
                  ? 'Corrected issuance'
                  : 'Initial issuance',
                detail: timestamp(row.issuedAt),
                href: isPersonalContext(session)
                  ? '/learning/records'
                  : '/family/records',
              })),
          };
        }
        case 'supervision': {
          const result = unwrap(
            await client.GET('/api/v1/supervision-assignments', {
              headers,
              signal,
              params,
            }),
          );
          return {
            nextCursor: result.nextCursor,
            items: result.items.map((row) => ({
              id: row.id,
              title: row.spaceName,
              state: row.releasedAt ? 'Released assignment' : 'Assigned',
              detail: `${row.role} · ${timestamp(row.startsAt)} to ${timestamp(row.endsAt)}`,
              href: '/facilitation',
            })),
          };
        }
        case 'participation': {
          if (!isPersonalContext(session))
            throw new Error('Select your own account.');
          const result = unwrap(
            await client.GET('/api/v1/me/participation', { signal, params }),
          );
          return {
            nextCursor: result.nextCursor,
            items: result.items.map((row) => ({
              id: row.id,
              title: row.title,
              state: row.state,
              detail: `${row.creditMode} · ${row.deliveryMode} · ${timestamp(row.startsAt)}`,
            })),
          };
        }
        case 'events': {
          if (!isPersonalContext(session))
            throw new Error('Select your own account.');
          const result = unwrap(
            await client.GET('/api/v1/me/events', { signal, params }),
          );
          return {
            nextCursor: result.nextCursor,
            items: result.items.map((row) => ({
              id: row.id,
              title: row.title,
              state: row.registrationState,
              detail: `${row.eventState} · ${timestamp(row.startsAt)}`,
            })),
          };
        }
        case 'teaching': {
          const result = unwrap(
            await client.GET('/api/v1/teaching-classes', {
              headers,
              signal,
              params,
            }),
          );
          return {
            nextCursor: result.nextCursor,
            items: result.items.map((row) => ({
              id: row.id,
              title: row.title,
              state: row.state,
              detail: row.deliveryMode,
              href: `/teaching/classes/${row.id}`,
            })),
          };
        }
        case 'facilitation': {
          const result = unwrap(
            await client.GET('/api/v1/facilitated-sessions', {
              headers,
              signal,
              params,
            }),
          );
          return {
            nextCursor: result.nextCursor,
            items: result.items.map((row) => ({
              id: row.id,
              title: row.title,
              state: row.state,
              detail: `Scheduled: ${timestamp(row.startsAt)} · Actual: ${timestamp(row.actualStart)} to ${timestamp(row.actualEnd)}`,
              href: `/sessions/${row.id}`,
            })),
          };
        }
        case 'dependents': {
          if (!isPersonalContext(session))
            throw new Error('Select your own account.');
          const result = unwrap(
            await client.GET('/api/v1/dependents', { headers, signal, params }),
          );
          return {
            nextCursor: result.nextCursor,
            items: result.items.map((row) => ({
              id: row.id,
              title: `${row.givenName} ${row.familyName}`,
              state: 'Relationship record',
              detail: `${timestamp(row.validFrom)} to ${row.validTo ? timestamp(row.validTo) : 'open'}`,
              href: '/family',
            })),
          };
        }
      }
    },
  );
  const data = query.loading || query.error ? undefined : query.data;
  return (
    <WorkspacePanel title="Source evidence">
      <DirectoryTable
        label="Report records"
        caption="Authorized records in the active context. No population totals are inferred."
        rows={data?.items ?? []}
        rowKey={(row) => row.id}
        columns={[
          {
            id: 'title',
            title: 'Record',
            render: (row) =>
              row.href ? <Link to={row.href}>{row.title}</Link> : row.title,
          },
          { id: 'state', title: 'State', render: (row) => row.state },
          { id: 'detail', title: 'Details', render: (row) => row.detail },
        ]}
        loading={query.loading ? 'Loading report evidence.' : false}
        {...(query.error
          ? {
              error:
                query.error instanceof Error
                  ? query.error.message
                  : 'Report unavailable.',
            }
          : {})}
        onRetry={() => void query.refetch()}
        empty={<EmptyState title="No matching records on this page" />}
      />
      <div className="action-row">
        <Button
          type="button"
          variant="outline"
          disabled={query.loading || cursors.length === 1}
          onClick={() => setCursors((current) => current.slice(0, -1))}
        >
          Previous
        </Button>
        <span>Page {cursors.length}</span>
        <Button
          type="button"
          variant="outline"
          disabled={
            query.loading ||
            !data?.nextCursor ||
            cursors.includes(data.nextCursor)
          }
          onClick={() => {
            if (data?.nextCursor && !cursors.includes(data.nextCursor)) {
              setCursors((current) => [
                ...current,
                data.nextCursor ?? undefined,
              ]);
            }
          }}
        >
          Next
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => void query.refetch()}
        >
          Refresh
        </Button>
      </div>
    </WorkspacePanel>
  );
}

function ClassProgress({
  classId,
  classTitle,
}: {
  classId: string;
  classTitle: string;
}) {
  const { context } = useApiContext();
  const { scopeKey, headers } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const progress = useSdkQuery(
    `${scopeKey}:report:learning-progress:${classId}`,
    async (signal) => ({
      value: unwrap(
        await client.GET('/api/v1/classes/{classId}/learning-progress', {
          headers,
          signal,
          params: { path: { classId } },
        }),
      ),
      readAt: new Date().toISOString(),
    }),
  );
  const data = progress.loading || progress.error ? undefined : progress.data;
  const values = data ? progressMeasureValues(data.value) : undefined;
  const measures = data
    ? classProgressContexts(classTitle, data.readAt)
    : undefined;
  return (
    <WorkspacePanel title="Class learning progress">
      <QueryState
        loading={
          progress.loading ? 'Loading verified learning progress.' : undefined
        }
        error={
          progress.error instanceof Error ? progress.error.message : undefined
        }
        onRetry={() => void progress.refetch()}
      >
        {data && values && measures ? (
          <>
            <p>
              Current Class enrollment progress. Read at{' '}
              {timestamp(data.readAt)}.
            </p>
            <div className="dashboard-grid">
              <StatCard
                label="Completed activities"
                value={values.activities}
                measureContext={measures.activities}
                hint="Server-computed curriculum activity counts"
              />
              <StatCard
                label="Verified learning minutes"
                value={values.minutes}
                measureContext={measures.minutes}
                hint="Verified learning time, not active study time"
              />
              <StatCard
                label="Active study seconds"
                value={values.seconds}
                measureContext={measures.seconds}
                hint="Server-computed study activity time"
              />
            </div>
            {values.partition && values.partition.total > 0 ? (
              <ReportChart
                spec={{
                  kind: 'distribution',
                  title: 'Curriculum activity completion',
                  description:
                    'Current completed and not-completed activities.',
                  valueLabel: 'Activities',
                  format: 'count',
                  population: 'Current authorized enrollment',
                  total: values.partition.total,
                  points: values.partition.points,
                }}
                measureContext={measures.activities}
              />
            ) : (
              <WorkspaceNotice tone="info">
                {values.partition
                  ? 'No curriculum activities in this projection.'
                  : 'Activity counts do not reconcile; chart unavailable.'}
              </WorkspaceNotice>
            )}
            <RecordFacts
              columns={2}
              items={[
                { label: 'Time basis', value: measures.activities.timeBasis },
                { label: 'Population', value: measures.activities.population },
                {
                  label: 'Verification',
                  value: measures.activities.verification,
                },
                {
                  label: 'Missing values',
                  value: measures.activities.missingValues,
                },
              ]}
            />
            <Link to={`/learning/classes/${classId}`}>Open Class evidence</Link>
          </>
        ) : null}
      </QueryState>
    </WorkspacePanel>
  );
}

function ClassReport({
  reader,
  reportKey,
}: {
  reader: ClassReader;
  reportKey: string;
}) {
  const { context } = useApiContext();
  const { scopeKey, session } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [params] = useSearchParams();
  const classId = params.get('classId');
  const classes = useSdkQuery(
    `${scopeKey}:report:authorized-classes`,
    (signal) => {
      if (
        !session ||
        (isPersonalContext(session) &&
          !session.workspace.capabilities.includes('read_learner'))
      ) {
        return Promise.reject(
          new Error('Select the learner account context to view this report.'),
        );
      }
      return collectLearningClasses({ api: context, client }, signal);
    },
  );
  const data = classes.loading || classes.error ? undefined : classes.data;
  const selected = classId
    ? data?.items.find((item) => item.id === classId)
    : data?.complete && data.items.length === 1
      ? data.items[0]
      : undefined;
  return (
    <>
      <WorkspacePanel title="Select a Class">
        <QueryState
          loading={classes.loading ? 'Loading authorized Classes.' : undefined}
          error={
            classes.error instanceof Error ? classes.error.message : undefined
          }
          onRetry={() => void classes.refetch()}
          isEmpty={data?.complete === true && data.items.length === 0}
          empty={<EmptyState title="No authorized Classes" />}
        >
          <ul className="workspace-list">
            {data?.items.map((item) => (
              <li key={item.id}>
                <Link to={`/reports/${reportKey}?classId=${item.id}`}>
                  {item.title}
                </Link>
                <span>{item.state}</span>
                {item.id === selected?.id ? (
                  <small>Selected Class</small>
                ) : null}
              </li>
            ))}
          </ul>
          {data && !data.complete ? (
            <WorkspaceNotice tone="attention">
              Additional Classes may exist. Narrow the current workspace.
            </WorkspaceNotice>
          ) : null}
        </QueryState>
      </WorkspacePanel>
      {selected ? (
        reader === 'progress' ? (
          <ClassProgress
            key={selected.id}
            classId={selected.id}
            classTitle={selected.title}
          />
        ) : (
          <SourceReport
            key={`${reader}:${selected.id}`}
            reader={reader}
            classId={selected.id}
          />
        )
      ) : classId && data ? (
        <WorkspaceNotice tone="info">
          This Class is not in the returned authorized collection.
        </WorkspaceNotice>
      ) : null}
    </>
  );
}

export function StandardReportPage() {
  const { reportKey } = useParams();
  const { session, scopeKey } = useSession();
  const report = session
    ? relevantReports(session).find((item) => item.key === reportKey)
    : undefined;
  return (
    <PageFrame id="main-content" width="dashboard" tabIndex={-1}>
      <PageHeader
        eyebrow="My reports"
        title={report?.title ?? 'Report unavailable'}
        subtitle={report?.description ?? 'Not available in the active context.'}
      />
      <ReportingNavigation />
      {report ? (
        <>
          <WorkspacePanel title="Report definition">
            <p>Definition version: {report.version}</p>
            <p>{report.source ?? 'Governed reporting service required'}</p>
            {report.metrics.length ? (
              <p>Planned governed measures: {report.metrics.join(', ')}</p>
            ) : null}
          </WorkspacePanel>
          {report.key === 'executive-scorecard' ? (
            <ExecutiveScorecard key={scopeKey} />
          ) : report.reader === 'progress' ||
            report.reader === 'assignments' ||
            report.reader === 'grades' ? (
            <ClassReport
              key={`${scopeKey}:${report.key}`}
              reader={report.reader}
              reportKey={report.key}
            />
          ) : report.reader === 'instructor-review' ? (
            <InstructorReviewReport key={scopeKey} />
          ) : report.reader === 'facilitator-period' ? (
            <FacilitatorPeriodReport key={scopeKey} />
          ) : report.reader === 'calendar-period' ? (
            <PersonalPeriodReport key={scopeKey} />
          ) : report.reader ? (
            <SourceReport
              key={`${scopeKey}:${report.key}`}
              reader={report.reader}
            />
          ) : (
            <WorkspaceNotice tone="info">
              Governed reporting execution is not yet available. No substitute
              population count, estimate or zero is displayed.
            </WorkspaceNotice>
          )}
        </>
      ) : (
        <EmptyState title="Select a report from your catalog" />
      )}
    </PageFrame>
  );
}
