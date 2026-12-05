import {
  Button,
  EmptyState,
  Field,
  QueryState,
  Select,
  StatusBadge,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useMemo, useState } from 'react';
import { PersonalAdvanceAttendance } from './advance-attendance-panel.js';
import { OperationForm, formText } from './operation-form.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { currentAttendance } from '../lib/learner-records.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

type Attendance =
  paths['/api/v1/me/daily-attendance']['get']['responses'][200]['content']['application/json']['items'][number];
type Excuse =
  paths['/api/v1/me/attendance-excuses']['get']['responses'][200]['content']['application/json']['items'][number];

export function PersonalAttendancePanel({ family }: { family: boolean }) {
  const { session, contexts, selectContext, contextPending, scopeKey } =
    useSession();
  const actorId = session?.actor.personId;
  const self =
    session?.context.grantKind === 'self' &&
    session.context.representedPersonId === actorId;
  const selfGrant = contexts.find(
    (entry) => entry.grantKind === 'self' && entry.personId === actorId,
  );
  if (!session || !actorId) {
    return (
      <WorkspaceNotice tone="info">
        Sign in to retrieve authorized attendance records.
      </WorkspaceNotice>
    );
  }
  if (family && !self) {
    return (
      <div className="page-stack">
        <WorkspaceNotice tone="info">
          Review the represented learner's attendance. An excuse request must be
          submitted in your own authenticated context.
        </WorkspaceNotice>
        <Button
          type="button"
          disabled={!selfGrant}
          loading={contextPending}
          onClick={() => {
            if (selfGrant) void selectContext(selfGrant.grantId);
          }}
        >
          Switch to my own context to submit requests
        </Button>
        <PersonalHistory
          key={scopeKey}
          learnerId={session.context.representedPersonId}
          canSubmit={false}
        />
      </div>
    );
  }
  return family ? (
    <GuardianAttendance key={scopeKey} />
  ) : (
    <PersonalHistory
      key={scopeKey}
      learnerId={session.context.representedPersonId}
      canSubmit={Boolean(self)}
    />
  );
}

function GuardianAttendance() {
  const { scopeKey, organizationHeaders } = useSession();
  const { context } = useApiContext();
  const client = useMemo(() => createApi(context), [context]);
  const [learnerId, setLearnerId] = useState('');
  const authorities = useSdkQuery(
    `${scopeKey}:attendance:guardian-authorities`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/guardian-authorities', {
              headers: organizationHeaders,
              signal,
              params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
            }),
          ),
        { maxPages: 10, signal },
      ),
  );
  const eligible = (authorities.data?.items ?? []).filter(
    (authority) =>
      authority.scope['attendance'] === true &&
      (!authority.validFrom || Date.parse(authority.validFrom) <= Date.now()) &&
      (!authority.validTo || Date.parse(authority.validTo) > Date.now()),
  );
  const choices = [
    ...new Map(eligible.map((item) => [item.personId, item])).values(),
  ];
  const selected = choices.some((item) => item.personId === learnerId);
  return (
    <div className="page-stack">
      <QueryState
        loading={
          authorities.loading ? 'Loading authorized dependents.' : undefined
        }
        error={
          authorities.error instanceof Error
            ? authorities.error.message
            : undefined
        }
        onRetry={() => void authorities.refetch()}
        isEmpty={authorities.data?.complete === true && choices.length === 0}
        empty={<EmptyState title="No attendance-authorized dependents" />}
      >
        <Field label="Learner">
          <Select
            value={selected ? learnerId : ''}
            onChange={(event) => setLearnerId(event.target.value)}
          >
            <option value="">Select a learner</option>
            {choices.map((item) => (
              <option key={item.personId} value={item.personId}>
                {item.givenName} {item.familyName}
              </option>
            ))}
          </Select>
        </Field>
      </QueryState>
      {selected && !authorities.error ? (
        <PersonalHistory key={learnerId} learnerId={learnerId} canSubmit />
      ) : null}
    </div>
  );
}

function PersonalHistory({
  learnerId,
  canSubmit,
}: {
  learnerId: string;
  canSubmit: boolean;
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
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
      <WorkspacePanel title="Current official attendance">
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
            <WorkspaceNotice tone="attention">
              Additional attendance records may exist.
            </WorkspaceNotice>
          ) : null}
          <div className="page-stack">
            {items.map((item) => (
              <WorkspacePanel
                key={item.id}
                title={item.attendanceDate}
                description={item.operationName}
              >
                <StatusBadge>{item.state}</StatusBadge>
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
              </WorkspacePanel>
            ))}
          </div>
        </QueryState>
      </WorkspacePanel>
      <WorkspacePanel
        title="Absence excuse requests"
        description="An excuse request does not change official attendance until an authorized review approves it."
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
            <WorkspaceNotice tone="attention">
              Additional request history may exist.
            </WorkspaceNotice>
          ) : null}
          <ul className="workspace-list">
            {requests.map((item) => (
              <li key={item.requestId}>
                <strong>{item.attendanceDate}</strong>
                <StatusBadge>{item.decision}</StatusBadge>
                <p>{item.requestReason}</p>
                {item.reviewReason ? <p>Review: {item.reviewReason}</p> : null}
                {!item.reviewable && item.decision === 'pending' ? (
                  <small>The original attendance revision changed.</small>
                ) : null}
              </li>
            ))}
          </ul>
        </QueryState>
      </WorkspacePanel>
    </div>
  );
}
