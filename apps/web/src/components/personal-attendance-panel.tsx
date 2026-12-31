import { requestStatus } from '../lib/request-status.js';
import { RequestSummary } from './request-summary.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  EmptyState,
  QueryState,
  StatusBadge,
  Notice,
  Panel,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { PersonalAdvanceAttendance } from './advance-attendance-panel.js';
import { OperationForm, formText } from './operation-form.js';
import { attendanceDayLabel } from '../lib/attendance-states.js';
import { formatDate } from '../lib/format.js';
import { unwrap } from '../lib/api.js';
import { currentAttendance } from '../lib/learner-records.js';
import { isPersonalContext } from '../lib/personal-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type Attendance =
  paths['/api/v1/me/daily-attendance']['get']['responses'][200]['content']['application/json']['items'][number];
type Excuse =
  paths['/api/v1/me/attendance-excuses']['get']['responses'][200]['content']['application/json']['items'][number];

/** The signed-in learner's own attendance. */
export function PersonalAttendancePanel() {
  const { session, scopeKey } = useSession();
  if (!session)
    return <Notice tone="info">Sign in to see attendance records.</Notice>;
  return (
    <LearnerAttendance
      key={scopeKey}
      learnerId={session.context.representedPersonId}
      canSubmit={isPersonalContext(session)}
    />
  );
}

/** One learner's attendance, absence notices and excuse requests. */
export function LearnerAttendance({
  learnerId,
  canSubmit,
}: {
  learnerId: string;
  canSubmit: boolean;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const records = useSdkQuery(
    `${scopeKey}:personal-attendance:${learnerId}`,
    (signal) =>
      iterateCollection<Attendance>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/me/daily-attendance', {
              headers,
              signal,
              params: {
                query: { learnerId, limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 10, signal },
      ),
  );
  const excuses = useSdkQuery(
    `${scopeKey}:personal-excuses:${learnerId}`,
    (signal) =>
      iterateCollection<Excuse>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/me/attendance-excuses', {
              headers,
              signal,
              params: {
                query: { learnerId, limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 10, signal },
      ),
  );
  const items = currentAttendance(records.data?.items ?? [], learnerId);
  const requests = (excuses.data?.items ?? []).filter(
    (item) => item.learnerId === learnerId,
  );
  const requestedIds = new Set(requests.map((item) => item.attendanceId));
  const mayRequest =
    canSubmit &&
    excuses.data?.complete === true &&
    !excuses.loading &&
    !excuses.error;
  return (
    <div className="page-stack">
      <PersonalAdvanceAttendance learnerId={learnerId} canSubmit={canSubmit} />
      <Panel title="Current official attendance">
        <QueryState
          loading={records.loading ? 'Loading attendance.' : undefined}
          error={
            records.error instanceof Error ? records.error.message : undefined
          }
          onRetry={() => void records.refetch()}
          isEmpty={
            !records.loading &&
            items.length === 0 &&
            records.data?.complete === true
          }
          empty={<EmptyState title="No current attendance records" />}
        >
          {records.data && !records.data.complete ? (
            <Notice tone="attention">
              Additional attendance records may exist.
            </Notice>
          ) : null}
          <div className="page-stack">
            {items.map((item) => (
              <Panel
                key={item.id}
                title={formatDate(item.attendanceDate)}
                description={item.operationName}
              >
                <StatusBadge>{attendanceDayLabel(item)}</StatusBadge>
                {item.supersedesId ? <p>Corrected official record</p> : null}
                {item.state === 'absent' &&
                mayRequest &&
                !requestedIds.has(item.id) ? (
                  <OperationForm
                    compact
                    fields={[
                      {
                        name: 'reason',
                        label: 'Reason for requesting an excuse',
                        type: 'textarea',
                        required: true,
                      },
                    ]}
                    submitLabel="Submit excuse request"
                    onSubmit={async (values) => {
                      const reason = formText(values['reason']).trim();
                      if (!reason || reason.length > 2000)
                        throw new Error(
                          'Enter a reason of 1–2,000 characters.',
                        );
                      return unwrap(
                        await client.POST(
                          '/api/v1/daily-attendance/{attendanceId}/excuse-requests',
                          {
                            headers,
                            params: { path: { attendanceId: item.id } },
                            body: {
                              reason,
                              idempotencyKey: formText(
                                values['idempotencyKey'],
                              ),
                            },
                          },
                        ),
                      );
                    }}
                    onSuccess={() =>
                      void Promise.all([records.refetch(), excuses.refetch()])
                    }
                  />
                ) : null}
              </Panel>
            ))}
          </div>
        </QueryState>
      </Panel>
      <Panel
        title="Absence excuse requests"
        description="An absence stays on the record until staff approve the excuse."
      >
        <QueryState
          loading={excuses.loading ? 'Loading requests.' : undefined}
          error={
            excuses.error instanceof Error ? excuses.error.message : undefined
          }
          onRetry={() => void excuses.refetch()}
          isEmpty={excuses.data?.complete === true && requests.length === 0}
          empty={<EmptyState title="No excuse requests" />}
        >
          {excuses.data && !excuses.data.complete ? (
            <Notice tone="attention">
              Additional request history may exist.
            </Notice>
          ) : null}
          <ul className="workspace-list">
            {requests.map((item) => (
              <li key={item.requestId}>
                <strong>{formatDate(item.attendanceDate)}</strong>
                <p>{item.requestReason}</p>
                <RequestSummary
                  status={requestStatus(item.decision)}
                  reason={item.reviewReason}
                />
                {!item.reviewable && item.decision === 'pending' ? (
                  <small>The attendance record has changed since.</small>
                ) : null}
              </li>
            ))}
          </ul>
        </QueryState>
      </Panel>
    </div>
  );
}
