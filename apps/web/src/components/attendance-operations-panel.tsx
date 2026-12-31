import { requestStatus } from '../lib/request-status.js';
import { RequestSummary } from './request-summary.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  DirectoryTable,
  EmptyState,
  Field,
  Input,
  QueryState,
  Select,
  Stack,
  StatusBadge,
  Notice,
  Panel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AttendancePeriodSummary,
  StaffAdvanceAttendance,
} from './advance-attendance-panel.js';
import { AttendanceLetters } from './attendance-letters.js';
import { AttendanceCodesPanel } from './attendance-codes-panel.js';
import { AttendanceConcerns, FrontDesk } from './school-office-desk.js';
import { OperationForm, formText } from './operation-form.js';
import { LearnerName } from './learner-name.js';
import { RequestScope } from './request-scope.js';
import { unwrap } from '../lib/api.js';
import {
  attendanceStateLabel,
  requiresEvidence,
} from '../lib/attendance-states.js';
import { attendanceChoices } from '../lib/attendance-codes.js';
import { useAttendanceCodes } from '../lib/use-attendance-codes.js';
import { formatDate } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { siteIsPartOfProgram } from '../lib/workspace-reach.js';

type RosterRow =
  paths['/api/v1/daily-attendance/recording-roster']['get']['responses'][200]['content']['application/json']['items'][number];
type ExpectedRow =
  paths['/api/v1/daily-attendance/expected']['get']['responses'][200]['content']['application/json']['items'][number];
type Batch =
  paths['/api/v1/daily-attendance/batches']['post']['requestBody']['content']['application/json'];
type Entry = Batch['entries'][number];
type Excuse =
  paths['/api/v1/attendance-excuses']['get']['responses'][200]['content']['application/json']['items'][number];

function localDate() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function AttendanceOperationsPanel({
  operationId,
  onChange,
}: {
  operationId: string;
  onChange: () => void;
}) {
  const { session, scopeKey } = useSession();
  const [params] = useSearchParams();
  // A Work queue item names the day, notice or excuse request it is about.
  const linkedDate = params.get('date') ?? '';
  const namedDay =
    /^\d{4}-\d{2}-\d{2}$/.test(linkedDate) && linkedDate <= localDate()
      ? linkedDate
      : '';
  const [date, setDate] = useState(() => namedDay || localDate());
  const noticeId = params.get('notice');
  const excuseId = params.get('excuse');
  const canWrite =
    session?.context.grantKind === 'self' &&
    session.context.representedPersonId === session.actor.personId &&
    session.workspace.capabilities.includes('write_attendance');
  const canRead = session?.workspace.capabilities.includes('read_attendance');
  const managesCodes =
    canRead &&
    session?.context.grantKind === 'self' &&
    session.workspace.capabilities.includes('write_catalog');
  if (!operationId || siteIsPartOfProgram(session?.workspace)) {
    return (
      <Notice tone="info">
        Choose a workspace for the whole program, not one site, to mark
        attendance and review excuses.
      </Notice>
    );
  }
  if (canWrite && excuseId)
    return (
      <ExcuseQueue
        key={`${scopeKey}:${operationId}:excuses`}
        operationId={operationId}
        requested={excuseId}
        onChange={onChange}
      />
    );
  if (canWrite && noticeId)
    return (
      <StaffAdvanceAttendance operationId={operationId} requested={noticeId} />
    );
  return (
    <Stack>
      {canRead ? (
        <FrontDesk
          key={`${scopeKey}:${operationId}:desk`}
          operationId={operationId}
          initialDate={namedDay}
          canWrite={Boolean(canWrite)}
          onChange={onChange}
        />
      ) : null}
      <Panel
        title="Attendance roster"
        description="Choose the day, then mark each learner. Room arrivals are attached for you, and the front desk records late arrivals and early departures. A learner left unmarked is not counted as absent."
      >
        <Field label="Attendance date">
          <Input
            type="date"
            value={date}
            required
            max={localDate()}
            onChange={(event) => setDate(event.target.value)}
          />
        </Field>
        {date ? (
          <RecordingRoster
            key={`${scopeKey}:${operationId}:${date}`}
            operationId={operationId}
            date={date}
            canWrite={Boolean(canWrite)}
            onChange={onChange}
          />
        ) : null}
      </Panel>
      {canRead ? <AttendanceConcerns operationId={operationId} /> : null}
      {canRead ? (
        <AttendanceLetters
          key={`${scopeKey}:${operationId}:letters`}
          operationId={operationId}
          canWrite={Boolean(canWrite)}
          canSetUp={Boolean(managesCodes)}
        />
      ) : null}
      {canRead ? <AttendancePeriodSummary operationId={operationId} /> : null}
      {canWrite ? <StaffAdvanceAttendance operationId={operationId} /> : null}
      {managesCodes ? <AttendanceCodes operationId={operationId} /> : null}
      {canWrite ? (
        <ExcuseQueue
          key={`${scopeKey}:${operationId}:excuses`}
          operationId={operationId}
          onChange={onChange}
        />
      ) : null}
    </Stack>
  );
}

function AttendanceCodes({ operationId }: { operationId: string }) {
  const codes = useAttendanceCodes(operationId);
  return <AttendanceCodesPanel operationId={operationId} codes={codes} />;
}

function RecordingRoster({
  operationId,
  date,
  canWrite,
  onChange,
}: {
  operationId: string;
  date: string;
  canWrite: boolean;
  onChange: () => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const choices = attendanceChoices(useAttendanceCodes(operationId).data ?? []);
  const [onlyExpected, setOnlyExpected] = useState(true);
  const [draft, setDraft] = useState<Record<string, Entry>>({});
  const [attempt, setAttempt] = useState<Batch>();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const roster = useSdkQuery(
    `${scopeKey}:attendance-roster:${operationId}:${date}`,
    (signal) =>
      iterateCollection<RosterRow>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/daily-attendance/recording-roster', {
              headers,
              signal,
              params: {
                query: {
                  operationId,
                  date,
                  limit: 50,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { maxPages: 10, signal },
      ),
  );
  const expected = useSdkQuery(
    `${scopeKey}:attendance-expected:${operationId}:${date}`,
    (signal) =>
      iterateCollection<ExpectedRow>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/daily-attendance/expected', {
              headers,
              signal,
              params: {
                query: {
                  operationId,
                  date,
                  limit: 50,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { maxPages: 10, signal },
      ),
  );
  const expectedIds = new Set(
    expected.data?.items.map((row) => row.enrollmentId),
  );
  const usable = !roster.loading && !roster.error && Boolean(roster.data);
  const expectedUsable =
    !expected.loading && !expected.error && Boolean(expected.data?.complete);
  const rows = (roster.data?.items ?? []).filter(
    (row) =>
      !onlyExpected || (expectedUsable && expectedIds.has(row.enrollmentId)),
  );
  const selected = Object.values(draft);
  const expectedRows = expected.data?.items ?? [];
  const marked = expectedRows.filter((row) => row.attendanceId !== null).length;
  const currentByEnrollment = new Map(
    roster.data?.items.map((row) => [row.enrollmentId, row]),
  );
  const stale = selected.some((entry) => {
    const row = currentByEnrollment.get(entry.enrollmentId);
    return (
      !row ||
      row.attendanceId !== (entry.priorAttendanceId ?? null) ||
      (requiresEvidence(entry.state) &&
        (entry.presenceIds.length === 0 ||
          entry.presenceIds.some((id) => !row.presenceIds.includes(id))))
    );
  });

  function choose(row: RosterRow, next: string) {
    if (attempt || pending) return;
    setNotice(undefined);
    setFailure(undefined);
    setDraft((previous) => {
      const changed = { ...previous };
      const choice = choices.find((entry) => entry.value === next);
      if (!choice) {
        delete changed[row.enrollmentId];
        return changed;
      }
      changed[row.enrollmentId] = {
        enrollmentId: row.enrollmentId,
        state: choice.state,
        ...(choice.codeId ? { codeId: choice.codeId } : {}),
        priorAttendanceId: row.attendanceId,
        presenceIds: requiresEvidence(choice.state) ? row.presenceIds : [],
      };
      return changed;
    });
  }

  async function submit() {
    if (
      pending ||
      (!attempt &&
        (!usable || stale || selected.length < 1 || selected.length > 50))
    )
      return;
    const body = attempt ?? {
      operationId,
      date,
      idempotencyKey: crypto.randomUUID(),
      entries: selected,
    };
    setAttempt(body);
    setPending(true);
    setFailure(undefined);
    try {
      const result = unwrap(
        await client.POST('/api/v1/daily-attendance/batches', {
          headers,
          body,
        }),
      );
      setNotice(
        `Attendance saved for ${result.items.length} ${result.items.length === 1 ? 'learner' : 'learners'}.`,
      );
      setDraft({});
      setAttempt(undefined);
      await Promise.all([roster.refetch(), expected.refetch()]);
      onChange();
    } catch (error) {
      setFailure(
        error instanceof Error
          ? error.message
          : 'We could not confirm that attendance was saved.',
      );
    } finally {
      setPending(false);
    }
  }

  const columns: DirectoryColumn<RosterRow>[] = [
    {
      id: 'learner',
      title: 'Learner',
      render: (row) => `${row.givenName} ${row.familyName}`,
    },
    { id: 'program', title: 'Program', render: (row) => row.deploymentName },
    {
      id: 'expected',
      title: 'Schedule',
      render: (row) =>
        !expectedUsable
          ? 'Not known'
          : expectedIds.has(row.enrollmentId)
            ? 'Expected onsite'
            : 'Not scheduled',
    },
    {
      id: 'state',
      title: 'Recorded',
      render: (row) => (
        <StatusBadge>
          {row.attendanceState
            ? attendanceStateLabel(row.attendanceState)
            : 'Unmarked'}
        </StatusBadge>
      ),
    },
    {
      id: 'evidence',
      title: 'Room arrivals',
      render: (row) => row.presenceIds.length,
    },
    {
      id: 'decision',
      title: 'Mark as',
      render: (row) =>
        canWrite ? (
          <Field label={`Mark ${row.givenName} ${row.familyName}`}>
            <Select
              value={
                draft[row.enrollmentId]?.codeId ??
                draft[row.enrollmentId]?.state ??
                ''
              }
              disabled={pending || Boolean(attempt)}
              onChange={(event) => choose(row, event.target.value)}
            >
              <option value="">No change</option>
              {choices.map((choice) => (
                <option
                  key={choice.value}
                  value={choice.value}
                  disabled={
                    requiresEvidence(choice.state) &&
                    row.presenceIds.length === 0
                  }
                >
                  {choice.label}
                </option>
              ))}
            </Select>
          </Field>
        ) : null,
    },
  ];

  return (
    <div className="page-stack">
      {expectedUsable ? (
        <p>
          Expected onsite: {expectedRows.length}. Marked: {marked}. Still to
          mark: {expectedRows.length - marked}.
        </p>
      ) : (
        <Notice tone="attention">
          We could not load everyone expected that day, so this list may be
          incomplete.
        </Notice>
      )}
      <Field label="Learners to show">
        <Select
          value={onlyExpected ? 'expected' : 'recording'}
          disabled={pending || Boolean(attempt) || selected.length > 0}
          onChange={(event) =>
            setOnlyExpected(event.target.value === 'expected')
          }
        >
          <option value="expected">Expected onsite that day</option>
          <option value="recording">Everyone enrolled</option>
        </Select>
      </Field>
      <DirectoryTable
        label="Daily attendance roster"
        caption="What is recorded for the day, and what you want to mark."
        rows={rows}
        columns={columns}
        rowKey={(row) => row.enrollmentId}
        loading={
          roster.loading || (onlyExpected && expected.loading)
            ? 'Loading attendance roster.'
            : false
        }
        {...(roster.error instanceof Error
          ? { error: roster.error.message }
          : onlyExpected && expected.error instanceof Error
            ? { error: expected.error.message }
            : {})}
        onRetry={() => void Promise.all([roster.refetch(), expected.refetch()])}
        empty={
          <EmptyState
            title="No learners match"
            description="Check the day, or show everyone enrolled."
          />
        }
      />
      {roster.data && !roster.data.complete ? (
        <Notice tone="attention">
          There are more learners than are shown here.
        </Notice>
      ) : null}
      {canWrite ? (
        <div className="page-stack">
          <p>
            {selected.length} selected. You can save up to 50 at a time.
            Present, late and partial need a room arrival that day.
          </p>
          {stale && !attempt ? (
            <Notice tone="attention">
              Something you selected has changed. Clear the selection and check
              the list again.
            </Notice>
          ) : null}
          {failure ? (
            <Notice tone="danger" announcement="assertive">
              {failure} Your choices are kept, so you can try again.
            </Notice>
          ) : null}
          {notice ? <Notice tone="success">{notice}</Notice> : null}
          <Button
            type="button"
            disabled={
              pending ||
              (!attempt &&
                (!usable ||
                  stale ||
                  selected.length === 0 ||
                  selected.length > 50))
            }
            loading={pending}
            onClick={() => void submit()}
          >
            {attempt ? 'Try again' : 'Save attendance'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={pending || (selected.length === 0 && !attempt)}
            onClick={() => {
              setDraft({});
              setAttempt(undefined);
              setFailure(undefined);
              void Promise.all([roster.refetch(), expected.refetch()]);
            }}
          >
            {attempt ? 'Discard and refresh' : 'Clear selection'}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function ExcuseQueue({
  operationId,
  requested = null,
  onChange,
}: {
  operationId: string;
  /** Shows only this request. */
  requested?: string | null;
  onChange: () => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const queue = useSdkQuery(
    `${scopeKey}:attendance-excuses:${operationId}`,
    (signal) =>
      iterateCollection<Excuse>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/attendance-excuses', {
              headers,
              signal,
              params: {
                query: {
                  operationId,
                  limit: 50,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { maxPages: 10, signal },
      ),
  );
  const items = (queue.data?.items ?? []).filter(
    (item) => !requested || item.requestId === requested,
  );
  return (
    <Panel
      title="Absence excuse requests"
      description="Approve a request to change the absence to excused. Deny it to keep the absence."
    >
      <QueryState
        loading={queue.loading ? 'Loading excuse requests.' : undefined}
        error={queue.error instanceof Error ? queue.error.message : undefined}
        onRetry={() => void queue.refetch()}
        isEmpty={queue.data?.complete === true && queue.data.items.length === 0}
        empty={<EmptyState title="No excuse requests" />}
      >
        {queue.data && !queue.data.complete ? (
          <Notice tone="attention">
            There are more requests than are shown here.
          </Notice>
        ) : null}
        <RequestScope
          requested={requested}
          ready={Boolean(queue.data)}
          found={items.length > 0}
          allHref="/attendance"
          allLabel="Show all attendance"
        >
          <div className="page-stack">
            {items.map((item) => (
              <Panel
                key={item.requestId}
                title={`Absence on ${formatDate(item.attendanceDate)}`}
              >
                <p>
                  Learner:{' '}
                  <LearnerName id={item.learnerId} name={item.learnerName} />
                </p>
                <p>Request: {item.requestReason}</p>
                <RequestSummary
                  status={requestStatus(item.decision)}
                  reason={item.reviewReason}
                />
                {item.reviewable ? (
                  <OperationForm
                    compact
                    fields={[
                      {
                        name: 'decision',
                        label: 'Review decision',
                        type: 'select',
                        required: true,
                        options: [
                          { value: 'approved', label: 'Approve and excuse' },
                          { value: 'denied', label: 'Decline' },
                        ],
                      },
                      {
                        name: 'reason',
                        label: 'Review reason',
                        type: 'textarea',
                        required: true,
                      },
                    ]}
                    submitLabel="Submit review"
                    onSubmit={async (values) => {
                      const decision = formText(values['decision']);
                      const reason = formText(values['reason']).trim();
                      if (
                        (decision !== 'approved' && decision !== 'denied') ||
                        !reason ||
                        reason.length > 2000
                      )
                        throw new Error(
                          'Select a decision and provide a reason of 1–2,000 characters.',
                        );
                      return unwrap(
                        await client.POST(
                          '/api/v1/attendance-excuses/{requestId}/review',
                          {
                            headers,
                            params: { path: { requestId: item.requestId } },
                            body: {
                              operationId,
                              decision,
                              reason,
                              idempotencyKey: formText(
                                values['idempotencyKey'],
                              ),
                            },
                          },
                        ),
                      );
                    }}
                    onSuccess={() => {
                      void queue.refetch();
                      onChange();
                    }}
                  />
                ) : item.decision === 'pending' ? (
                  <Notice tone="info">
                    The absence has changed since, so there is nothing to
                    review.
                  </Notice>
                ) : null}
              </Panel>
            ))}
          </div>
        </RequestScope>
      </QueryState>
    </Panel>
  );
}
