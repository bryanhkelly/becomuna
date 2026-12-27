import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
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
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { OperationForm, formText } from './operation-form.js';
import { RequestScope } from './request-scope.js';
import { useDirectoryOrganization } from '../lib/directory-organization.js';
import { formatDate, formatDateTime } from '../lib/format.js';
import { usePersonNames } from '../lib/person-names.js';
import { learnerName } from '../lib/staff-work.js';

type Notice =
  paths['/api/v1/me/attendance-absence-notices']['get']['responses'][200]['content']['application/json']['items'][number];
type Day =
  paths['/api/v1/me/attendance-notice-days']['get']['responses'][200]['content']['application/json']['items'][number];
type Summary =
  paths['/api/v1/daily-attendance/period-summary']['get']['responses'][200]['content']['application/json']['items'][number];

function dayString(offset = 0) {
  const day = new Date();
  day.setDate(day.getDate() + offset);
  return [
    day.getFullYear(),
    String(day.getMonth() + 1).padStart(2, '0'),
    String(day.getDate()).padStart(2, '0'),
  ].join('-');
}

function validRange(from: string, to: string) {
  const days = (Date.parse(to) - Date.parse(from)) / 86400000;
  return Number.isInteger(days) && days >= 0 && days <= 30;
}

function dayKey(day: Day) {
  return day.enrollmentId + ':' + day.attendanceDate;
}

export function PersonalAdvanceAttendance({
  learnerId,
  canSubmit,
}: {
  learnerId: string;
  canSubmit: boolean;
}) {
  const { client, headers, scopeKey, session } = useScopedSdk();
  const [from, setFrom] = useState(() => dayString());
  const [to, setTo] = useState(() => dayString(14));
  const [selectedKey, setSelectedKey] = useState('');
  const rangeValid = validRange(from, to);
  const upcoming = useSdkQuery(
    `${scopeKey}:notice-days:${learnerId}:${from}:${to}`,
    async (signal) => {
      if (!rangeValid) return { items: [] };
      return unwrap(
        await client.GET('/api/v1/me/attendance-notice-days', {
          headers,
          signal,
          params: { query: { learnerId, from, to } },
        }),
      );
    },
  );
  const notices = useSdkQuery(
    `${scopeKey}:personal-advance-notices:${learnerId}`,
    (signal) =>
      iterateCollection<Notice>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/me/attendance-absence-notices', {
              headers,
              signal,
              params: {
                query: { learnerId, limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { signal, maxPages: 10 },
      ),
  );
  const history = notices.data?.items ?? [];
  const occupied = new Set(
    history
      .filter((item) => item.state !== 'withdrawn')
      .map((item) => item.enrollmentId + ':' + item.attendanceDate),
  );
  const eligible = (upcoming.data?.items ?? []).filter(
    (item) => !occupied.has(dayKey(item)),
  );
  const selected = eligible.find((item) => dayKey(item) === selectedKey);
  const ready =
    rangeValid &&
    !upcoming.loading &&
    !upcoming.error &&
    !notices.loading &&
    !notices.error &&
    notices.data?.complete === true;
  return (
    <Panel
      title="Advance absence notices"
      description="Notify the program of an upcoming absence. A notice is not an official absence or an approved excuse."
    >
      {canSubmit ? (
        <div className="page-stack">
          <Field label="From date">
            <Input
              type="date"
              value={from}
              onChange={(event) => {
                setFrom(event.target.value);
                setSelectedKey('');
              }}
            />
          </Field>
          <Field label="Through date">
            <Input
              type="date"
              value={to}
              onChange={(event) => {
                setTo(event.target.value);
                setSelectedKey('');
              }}
            />
          </Field>
          {!rangeValid ? (
            <Notice tone="attention">
              Choose an ordered date range of at most 31 days.
            </Notice>
          ) : null}
          <QueryState
            loading={upcoming.loading ? 'Loading scheduled days.' : undefined}
            error={
              upcoming.error instanceof Error
                ? upcoming.error.message
                : undefined
            }
            onRetry={() => void upcoming.refetch()}
          >
            {ready ? (
              <Field label="Scheduled enrollment day">
                <Select
                  value={selected ? selectedKey : ''}
                  onChange={(event) => setSelectedKey(event.target.value)}
                >
                  <option value="">Choose a scheduled day</option>
                  {eligible.map((day) => (
                    <option key={dayKey(day)} value={dayKey(day)}>
                      {day.attendanceDate} · {day.operationName} ·{' '}
                      {day.programName}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
          </QueryState>
          {ready && eligible.length === 0 ? (
            <EmptyState
              title="No available scheduled days"
              description="Choose another date range or review previously submitted notices."
            />
          ) : null}
          {ready && selected ? (
            <OperationForm
              key={selectedKey}
              compact
              fields={[
                {
                  name: 'reason',
                  label: 'Absence reason',
                  type: 'textarea',
                  required: true,
                },
              ]}
              submitLabel="Send advance notice"
              onSubmit={async (values) => {
                const reason = formText(values['reason']).trim();
                if (!reason || reason.length > 2000)
                  throw new Error('Enter a reason of 1–2,000 characters.');
                return unwrap(
                  await client.POST('/api/v1/attendance-absence-notices', {
                    headers,
                    body: {
                      enrollmentId: selected.enrollmentId,
                      attendanceDate: selected.attendanceDate,
                      reason,
                      idempotencyKey: formText(values['idempotencyKey']),
                    },
                  }),
                );
              }}
              onSuccess={() => {
                setSelectedKey('');
                void Promise.all([notices.refetch(), upcoming.refetch()]);
              }}
            />
          ) : null}
        </div>
      ) : null}
      <QueryState
        loading={notices.loading ? 'Loading notice history.' : undefined}
        error={
          notices.error instanceof Error ? notices.error.message : undefined
        }
        onRetry={() => void notices.refetch()}
        isEmpty={notices.data?.complete === true && history.length === 0}
        empty={<EmptyState title="No advance notices" />}
      >
        {notices.data && !notices.data.complete ? (
          <Notice tone="attention">
            Additional notice history exists. New submissions require complete
            history.
          </Notice>
        ) : null}
        {history.map((notice) => (
          <Panel
            key={notice.noticeId}
            title={notice.attendanceDate}
            description={notice.programName}
          >
            <StatusBadge>{notice.state}</StatusBadge>
            <p>{notice.reason}</p>
            {notice.resolvedAt ? (
              <p>Resolved {formatDateTime(notice.resolvedAt)}</p>
            ) : null}
            {canSubmit &&
            notice.state === 'submitted' &&
            notice.reportedBy === session?.actor.personId ? (
              <OperationForm
                compact
                fields={[]}
                submitLabel="Withdraw notice"
                onSubmit={async (values) =>
                  unwrap(
                    await client.POST(
                      '/api/v1/attendance-absence-notices/{noticeId}/resolve',
                      {
                        headers,
                        params: { path: { noticeId: notice.noticeId } },
                        body: {
                          state: 'withdrawn',
                          idempotencyKey: formText(values['idempotencyKey']),
                        },
                      },
                    ),
                  )
                }
                onSuccess={() =>
                  void Promise.all([notices.refetch(), upcoming.refetch()])
                }
              />
            ) : null}
          </Panel>
        ))}
      </QueryState>
    </Panel>
  );
}

export function StaffAdvanceAttendance({
  operationId,
  requested = null,
}: {
  operationId: string;
  /** Shows only this notice. */
  requested?: string | null;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const query = useSdkQuery(
    `${scopeKey}:advance-notices:${operationId}`,
    (signal) =>
      iterateCollection<Notice>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/attendance-absence-notices', {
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
        { signal, maxPages: 10 },
      ),
  );
  const names = usePersonNames(useDirectoryOrganization());
  const items = (query.data?.items ?? []).filter(
    (notice) => !requested || notice.noticeId === requested,
  );
  return (
    <Panel
      title="Advance absence notices"
      description="Acknowledge incoming notices without changing official attendance."
    >
      <QueryState
        loading={query.loading ? 'Loading notices.' : undefined}
        error={query.error instanceof Error ? query.error.message : undefined}
        onRetry={() => void query.refetch()}
        isEmpty={query.data?.complete === true && query.data.items.length === 0}
        empty={<EmptyState title="No authorized absence notices" />}
      >
        {query.data && !query.data.complete ? (
          <Notice tone="attention">Additional notice history may exist.</Notice>
        ) : null}
        <RequestScope
          requested={requested}
          ready={Boolean(query.data)}
          found={items.length > 0}
          allHref="/attendance"
          allLabel="Show all attendance"
        >
          {items.map((notice) => (
            <Panel
              key={notice.noticeId}
              title={formatDate(notice.attendanceDate)}
              description={notice.programName}
            >
              <p>Learner: {learnerName(names, notice.learnerId)}</p>
              <StatusBadge>{notice.state}</StatusBadge>
              <p>{notice.reason}</p>
              {notice.state === 'submitted' ? (
                <OperationForm
                  compact
                  fields={[]}
                  submitLabel="Acknowledge notice"
                  onSubmit={async (values) =>
                    unwrap(
                      await client.POST(
                        '/api/v1/attendance-absence-notices/{noticeId}/resolve',
                        {
                          headers,
                          params: { path: { noticeId: notice.noticeId } },
                          body: {
                            state: 'acknowledged',
                            operationId,
                            idempotencyKey: formText(values['idempotencyKey']),
                          },
                        },
                      ),
                    )
                  }
                  onSuccess={() => query.refetch()}
                />
              ) : null}
            </Panel>
          ))}
        </RequestScope>
      </QueryState>
    </Panel>
  );
}

const summaryColumns: DirectoryColumn<Summary>[] = [
  { id: 'date', title: 'Date', render: (row) => row.attendanceDate },
  { id: 'expected', title: 'Expected', render: (row) => row.expected },
  { id: 'marked', title: 'Marked', render: (row) => row.marked },
  { id: 'unmarked', title: 'Unmarked', render: (row) => row.unmarked },
  { id: 'present', title: 'Present', render: (row) => row.present },
  { id: 'late', title: 'Late', render: (row) => row.late },
  { id: 'partial', title: 'Partial', render: (row) => row.partial },
  { id: 'absent', title: 'Absent', render: (row) => row.absent },
  { id: 'excused', title: 'Excused', render: (row) => row.excused },
];

export function AttendancePeriodSummary({
  operationId,
}: {
  operationId: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const [from, setFrom] = useState(() => dayString(-6));
  const [to, setTo] = useState(() => dayString());
  const valid = validRange(from, to) && to <= dayString();
  const summary = useSdkQuery(
    `${scopeKey}:attendance-summary:${operationId}:${from}:${to}`,
    async (signal) => {
      if (!valid) return { items: [] };
      return unwrap(
        await client.GET('/api/v1/daily-attendance/period-summary', {
          headers,
          signal,
          params: { query: { operationId, from, to } },
        }),
      );
    },
  );
  return (
    <Panel
      title="Attendance period summary"
      description="Reconciled counts of scheduled onsite learner-days and their current official decisions."
    >
      <Field label="From date">
        <Input
          type="date"
          value={from}
          max={dayString()}
          onChange={(event) => setFrom(event.target.value)}
        />
      </Field>
      <Field label="Through date">
        <Input
          type="date"
          value={to}
          max={dayString()}
          onChange={(event) => setTo(event.target.value)}
        />
      </Field>
      <Notice tone="info">
        Unmarked is not absent. These scheduled learner-day counts are not
        formal district attendance rates.
      </Notice>
      {!valid ? (
        <Notice tone="attention">Select at most 31 days through today.</Notice>
      ) : (
        <DirectoryTable
          label="Attendance summary by date"
          caption="Expected days equal marked plus unmarked; marked equals the five explicit attendance states."
          columns={summaryColumns}
          rows={
            summary.loading || summary.error ? [] : (summary.data?.items ?? [])
          }
          rowKey={(row) => row.attendanceDate}
          loading={summary.loading ? 'Loading attendance summary.' : false}
          {...(summary.error instanceof Error
            ? { error: summary.error.message }
            : {})}
          onRetry={() => void summary.refetch()}
          empty={<EmptyState title="No authorized summary" />}
        />
      )}
    </Panel>
  );
}
