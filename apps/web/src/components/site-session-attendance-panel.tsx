import { today, workspaceTimeZone } from '../lib/calendar-time.js';
import { usePersonPageOrganization } from '../lib/person-names.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  DirectoryTable,
  EmptyState,
  Field,
  Input,
  PageFrame,
  PageHeader,
  StatusBadge,
  Notice,
  Panel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import {
  hasWorkspaceExperience,
  iterateCollection,
  type paths,
} from '@becomuna/sdk';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { OperationForm, formText } from './operation-form.js';
import { unwrap } from '../lib/api.js';
import {
  matchingLearner,
  siteSessionRecordLinks,
} from '../lib/person-record-links.js';
import { RecordLinks } from './person-record-links.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { formatDateTime } from '../lib/format.js';
import { deskNote } from '../lib/school-office.js';
import { needsAbsenceReason } from '../lib/session-rooms.js';

type RosterRow =
  paths['/api/v1/operations/{operationId}/sites/{siteId}/session-attendance']['get']['responses'][200]['content']['application/json']['items'][number];

export function SiteSessionAttendancePage({
  operationId,
  siteId,
}: {
  operationId: string;
  siteId: string;
}) {
  const { scopeKey, session } = useSession();
  const [searchParams] = useSearchParams();
  const learnerId = searchParams.get('learnerId');
  const [date, setDate] = useState(() =>
    today(workspaceTimeZone(session?.workspace)),
  );
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        title="Site attendance"
        subtitle={session?.workspace.siteName ?? 'Selected site'}
      />
      <Notice tone="info">
        These are independent Class session attendance decisions for the exact
        selected site. They do not change official daily attendance, guardian
        excuses, physical custody, or grades.
      </Notice>
      <Panel title="Session attendance roster">
        <Field label="Date at this site">
          <Input
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </Field>
        {learnerId ? (
          <Notice tone="info">
            Showing loaded site session attendance for this learner. This is not
            official daily attendance.{' '}
            <Link to="/attendance">Show every loaded record</Link>
          </Notice>
        ) : null}
        {operationId && date ? (
          <SiteRoster
            key={`${scopeKey}:${operationId}:${siteId}:${date}`}
            operationId={operationId}
            siteId={siteId}
            date={date}
            learnerId={learnerId}
          />
        ) : (
          <Notice tone="info">Choose a workspace and a date.</Notice>
        )}
      </Panel>
    </PageFrame>
  );
}

function SiteRoster({
  operationId,
  siteId,
  date,
  learnerId,
}: {
  operationId: string;
  siteId: string;
  date: string;
  learnerId: string | null;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const { session } = useSession();
  const personPageOrganization = usePersonPageOrganization();
  const teacher = hasWorkspaceExperience(session?.workspace, 'teacher');
  const instructional = hasWorkspaceExperience(
    session?.workspace,
    'instructional',
  );
  const [selection, setSelection] = useState<string>();
  const [confirmation, setConfirmation] = useState<string>();
  const roster = useSdkQuery(
    `${scopeKey}:site-session-attendance:${operationId}:${siteId}:${date}`,
    (signal) =>
      iterateCollection<RosterRow>(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/operations/{operationId}/sites/{siteId}/session-attendance',
              {
                headers,
                signal,
                params: {
                  path: { operationId, siteId },
                  query: { date, limit: 50, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { signal, maxPages: 10 },
      ),
  );
  const selected = roster.data?.items.find(
    (row) => row.participantId === selection,
  );
  const sessionLinks = (row: RosterRow) =>
    siteSessionRecordLinks({
      learnerId: row.learnerId,
      classId: row.classId,
      occurrenceId: row.occurrenceId,
      teacher,
      instructional,
      organizationId: personPageOrganization(row.learnerId),
    });
  const columns: DirectoryColumn<RosterRow>[] = [
    {
      id: 'learner',
      title: 'Learner',
      render: (row) => (
        <div className="page-stack">
          <span>{`${row.givenName} ${row.familyName}`}</span>
          <RecordLinks
            links={sessionLinks(row).slice(1)}
            label={`Records for ${row.givenName} ${row.familyName} in ${row.classTitle}, ${formatDateTime(row.startsAt)}`}
          />
        </div>
      ),
    },
    {
      id: 'class',
      title: 'Class',
      render: (row) => {
        const classLink = sessionLinks(row)[0];
        return classLink ? (
          <Link to={classLink.href}>{row.classTitle}</Link>
        ) : (
          row.classTitle
        );
      },
    },
    {
      id: 'start',
      title: 'Starts',
      render: (row) => formatDateTime(row.startsAt),
    },
    { id: 'session', title: 'Session', render: (row) => row.sessionState },
    {
      id: 'attendance',
      title: 'Attendance',
      render: (row) => (
        <StatusBadge>{row.attendanceState ?? 'Unmarked'}</StatusBadge>
      ),
    },
    {
      id: 'reason',
      title: 'Why they were away',
      render: (row) => row.reason ?? '—',
    },
    {
      id: 'desk',
      title: 'Front desk',
      render: (row) => (row.desk ? deskNote(row.desk) : '—'),
    },
    {
      id: 'action',
      title: 'Action',
      render: (row) =>
        row.canRecord ? (
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setSelection(row.participantId);
              setConfirmation(undefined);
            }}
          >
            {row.revisionId ? 'Correct' : 'Record'}
          </Button>
        ) : (
          'Read only'
        ),
    },
  ];
  return (
    <div className="page-stack">
      <DirectoryTable
        label="Site session attendance"
        caption="Class participants and their attendance at this site."
        rows={matchingLearner(roster.data?.items ?? [], learnerId)}
        columns={columns}
        rowKey={(row) => row.participantId}
        loading={roster.loading ? 'Loading site attendance.' : false}
        {...(roster.error instanceof Error
          ? { error: roster.error.message }
          : {})}
        onRetry={() => void roster.refetch()}
        empty={
          <EmptyState
            title="No one is expected at this session"
            description="Only exact-site, eligible participants are shown."
          />
        }
      />
      {roster.data && !roster.data.complete ? (
        <Notice tone="attention">More participants may exist.</Notice>
      ) : null}
      {confirmation ? <Notice tone="success">{confirmation}</Notice> : null}
      {selected && selected.canRecord && !roster.loading && !roster.error ? (
        <Panel
          title={
            selected.revisionId
              ? 'Correct session attendance'
              : 'Record session attendance'
          }
          description={`${selected.givenName} ${selected.familyName} — ${selected.classTitle}`}
        >
          {selected.verificationClosesAt ? (
            <p>
              You can record this until{' '}
              {formatDateTime(selected.verificationClosesAt)}.
            </p>
          ) : null}
          <OperationForm
            key={`${selected.participantId}:${selected.revisionId ?? 'initial'}:${selected.runId ?? 'standard'}`}
            fields={[
              {
                name: 'state',
                label: 'Attendance',
                type: 'select',
                required: true,
                ...(selected.desk
                  ? {
                      description: `${deskNote(selected.desk)}. Record what happened in this class.`,
                      ...(selected.revisionId
                        ? {}
                        : { initialValue: selected.desk.suggested }),
                    }
                  : {}),
                options: [
                  { value: 'present', label: 'Present' },
                  { value: 'late', label: 'Late' },
                  { value: 'partial', label: 'Partial' },
                  { value: 'absent', label: 'Absent' },
                  { value: 'excused', label: 'Excused' },
                ],
              },
              {
                name: 'explanation',
                label: 'Why they were away',
                description:
                  'Needed for an absence, excused or not. Whoever takes or reads this attendance can see it, so leave out health details.',
                type: 'textarea',
                ...(selected.reason ? { initialValue: selected.reason } : {}),
              },
            ]}
            submitLabel="Save attendance decision"
            onSubmit={async (values) => {
              const state = formText(values['state']);
              if (
                state !== 'present' &&
                state !== 'late' &&
                state !== 'partial' &&
                state !== 'absent' &&
                state !== 'excused'
              )
                throw new Error('Choose an attendance decision.');
              const explanation = formText(values['explanation']).trim();
              if (needsAbsenceReason(state) && !explanation)
                throw new Error('Say why they were away.');
              if (explanation.length > 2000)
                throw new Error('Use up to 2,000 characters for the reason.');
              return unwrap(
                await client.POST(
                  '/api/v1/session-participants/{participantId}/attendance',
                  {
                    headers,
                    params: { path: { participantId: selected.participantId } },
                    body: {
                      revisionId: formText(values['idempotencyKey']),
                      expectedHead: selected.revisionId,
                      state,
                      ...(selected.runId ? { runId: selected.runId } : {}),
                      ...(explanation ? { explanation } : {}),
                    },
                  },
                ),
              );
            }}
            onSuccess={() => {
              setSelection(undefined);
              setConfirmation('Attendance saved.');
              void roster.refetch();
            }}
          />
        </Panel>
      ) : selection ? (
        <Notice tone="attention">
          The selected participant is unavailable or no longer eligible for
          recording. Refresh and select a current row.
        </Notice>
      ) : null}
    </div>
  );
}
