import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  DirectoryTable,
  EmptyState,
  Field,
  Input,
  QueryState,
  Select,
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
import { OperationForm, formText } from './operation-form.js';
import { RequestScope } from './request-scope.js';
import { unwrap } from '../lib/api.js';
import { useDirectoryOrganization } from '../lib/directory-organization.js';
import { formatDate } from '../lib/format.js';
import { usePersonNames } from '../lib/person-names.js';
import { learnerName } from '../lib/staff-work.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type RosterRow =
  paths['/api/v1/daily-attendance/recording-roster']['get']['responses'][200]['content']['application/json']['items'][number];
type ExpectedRow =
  paths['/api/v1/daily-attendance/expected']['get']['responses'][200]['content']['application/json']['items'][number];
type Batch =
  paths['/api/v1/daily-attendance/batches']['post']['requestBody']['content']['application/json'];
type Entry = Batch['entries'][number];
type State = Entry['state'];
type Excuse =
  paths['/api/v1/attendance-excuses']['get']['responses'][200]['content']['application/json']['items'][number];

const states: { value: State; label: string }[] = [
  { value: 'present', label: 'Present' },
  { value: 'late', label: 'Late' },
  { value: 'partial', label: 'Partial' },
  { value: 'absent', label: 'Absent' },
  { value: 'excused', label: 'Excused' },
];

function requiresEvidence(state: State) {
  return state === 'present' || state === 'late' || state === 'partial';
}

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
  const [date, setDate] = useState(() =>
    /^\d{4}-\d{2}-\d{2}$/.test(linkedDate) && linkedDate <= localDate()
      ? linkedDate
      : localDate(),
  );
  const noticeId = params.get('notice');
  const excuseId = params.get('excuse');
  const canWrite =
    session?.context.grantKind === 'self' &&
    session.context.representedPersonId === session.actor.personId &&
    session.workspace.capabilities.includes('write_attendance');
  if (!operationId || session?.workspace.siteScoped) {
    return (
      <Notice tone="info">
        Select an authorized operation-wide workspace for the recording roster
        and excuse review. A site selection must not expand attendance access.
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
    <div className="page-stack">
      <Panel
        title="Attendance roster"
        description="Choose the date at the delivery location. Unmarked rows are never automatically absent."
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
      {session?.workspace.capabilities.includes('read_attendance') ? (
        <AttendancePeriodSummary operationId={operationId} />
      ) : null}
      {canWrite ? <StaffAdvanceAttendance operationId={operationId} /> : null}
      {canWrite ? (
        <ExcuseQueue
          key={`${scopeKey}:${operationId}:excuses`}
          operationId={operationId}
          onChange={onChange}
        />
      ) : null}
    </div>
  );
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
      const state = states.find((entry) => entry.value === next)?.value;
      if (!state) {
        delete changed[row.enrollmentId];
        return changed;
      }
      changed[row.enrollmentId] = {
        enrollmentId: row.enrollmentId,
        state,
        priorAttendanceId: row.attendanceId,
        presenceIds: requiresEvidence(state) ? row.presenceIds : [],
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
        `Server accepted ${result.items.length} explicit attendance decisions.`,
      );
      setDraft({});
      setAttempt(undefined);
      await Promise.all([roster.refetch(), expected.refetch()]);
      onChange();
    } catch (error) {
      setFailure(
        error instanceof Error
          ? error.message
          : 'Attendance submission was not confirmed.',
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
      title: 'Expectation',
      render: (row) =>
        !expectedUsable
          ? 'Not verified'
          : expectedIds.has(row.enrollmentId)
            ? 'Scheduled onsite'
            : 'Not in scheduled roster',
    },
    {
      id: 'state',
      title: 'Current decision',
      render: (row) => (
        <StatusBadge>{row.attendanceState ?? 'Unmarked'}</StatusBadge>
      ),
    },
    {
      id: 'evidence',
      title: 'Presence records',
      render: (row) => row.presenceIds.length,
    },
    {
      id: 'decision',
      title: 'New decision',
      render: (row) =>
        canWrite ? (
          <Field label={`Decision for ${row.givenName} ${row.familyName}`}>
            <Select
              value={draft[row.enrollmentId]?.state ?? ''}
              disabled={pending || Boolean(attempt)}
              onChange={(event) => choose(row, event.target.value)}
            >
              <option value="">No change</option>
              {states.map((state) => (
                <option
                  key={state.value}
                  value={state.value}
                  disabled={
                    requiresEvidence(state.value) &&
                    row.presenceIds.length === 0
                  }
                >
                  {state.label}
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
          {expectedRows.length} scheduled onsite learner-days; {marked} marked;{' '}
          {expectedRows.length - marked} unmarked. This is record completion,
          not an attendance rate.
        </p>
      ) : (
        <Notice tone="attention">
          The complete scheduled expectation is unavailable. Do not interpret
          this as zero expected attendance.
        </Notice>
      )}
      <Field label="Roster view">
        <Select
          value={onlyExpected ? 'expected' : 'recording'}
          disabled={pending || Boolean(attempt) || selected.length > 0}
          onChange={(event) =>
            setOnlyExpected(event.target.value === 'expected')
          }
        >
          <option value="expected">Scheduled onsite expectations</option>
          <option value="recording">Authorized recording roster</option>
        </Select>
      </Field>
      <DirectoryTable
        label="Daily attendance roster"
        caption="Current decisions and explicit recording choices for the selected day."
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
            title="No matching authorized roster rows"
            description="Check the date, schedule and selected operation."
          />
        }
      />
      {roster.data && !roster.data.complete ? (
        <Notice tone="attention">
          Additional recording roster rows may exist. The loaded rows are not
          the full attendance denominator.
        </Notice>
      ) : null}
      {canWrite ? (
        <div className="page-stack">
          <p>
            {selected.length} explicit decisions selected. Up to 50 may be
            submitted atomically. All matching presence records are pinned for a
            presence-based decision.
          </p>
          {stale && !attempt ? (
            <Notice tone="attention">
              A selected record changed or its evidence is unavailable. Clear
              the selection and review the current roster.
            </Notice>
          ) : null}
          {failure ? (
            <Notice tone="danger" announcement="assertive">
              {failure} The original request is retained for an exact retry.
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
            {attempt
              ? 'Retry same attendance batch'
              : 'Record selected decisions'}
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
            {attempt ? 'Discard retry and refresh records' : 'Clear selection'}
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
  const names = usePersonNames(useDirectoryOrganization());
  const items = (queue.data?.items ?? []).filter(
    (item) => !requested || item.requestId === requested,
  );
  return (
    <Panel
      title="Absence excuse requests"
      description="Review an explicit absence request. Approval creates an official corrected decision; denial preserves the absence."
    >
      <QueryState
        loading={queue.loading ? 'Loading excuse requests.' : undefined}
        error={queue.error instanceof Error ? queue.error.message : undefined}
        onRetry={() => void queue.refetch()}
        isEmpty={queue.data?.complete === true && queue.data.items.length === 0}
        empty={<EmptyState title="No authorized excuse requests" />}
      >
        {queue.data && !queue.data.complete ? (
          <Notice tone="attention">
            Additional requests may exist beyond the loaded history.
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
                <p>Learner: {learnerName(names, item.learnerId)}</p>
                <p>Request: {item.requestReason}</p>
                <StatusBadge>{item.decision}</StatusBadge>
                {item.reviewReason ? <p>Review: {item.reviewReason}</p> : null}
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
                          { value: 'denied', label: 'Deny' },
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
                    The original absence has changed and is no longer
                    reviewable.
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
