import {
  Button,
  EmptyState,
  Field,
  Notice,
  Panel,
  QueryState,
  Select,
  StatusBadge,
  Textarea,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useId, useRef, useState } from 'react';
import { requestId, unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';
import { SupervisionDutyActions } from './supervision-duty-actions.js';
import { SupervisionLearnerPresence } from './supervision-learner-presence.js';

type SupervisionRole = 'primary' | 'backup' | 'additional';

const ROLE_LABEL: Record<SupervisionRole, string> = {
  primary: 'Primary',
  backup: 'Backup',
  additional: 'Additional',
};

function dutyLabel(state: string | null): string {
  if (state === 'check_in') return 'On duty';
  if (state === 'check_out') return 'Off duty';
  if (state === 'handoff') return 'Handed off';
  return 'Not checked in';
}

function messageOf(error: unknown): string | undefined {
  return error instanceof Error ? error.message : undefined;
}

/** The session's room, block and whether supervision is required. Shared by
 * key with every consumer of the same session. */
export function useSessionSupervision(occurrenceId: string) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:session-supervision:${occurrenceId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/class-sessions/{occurrenceId}/supervision', {
          headers,
          signal,
          params: { path: { occurrenceId } },
        }),
      ),
  );
}

/** Placements on a supervision block with their latest duty state. */
export function useSupervisionBlockStaff(blockId: string | null) {
  const { client, headers, scopeKey } = useScopedSdk();
  return useSdkQuery(
    `${scopeKey}:supervision-block-staff:${blockId ?? 'none'}`,
    async (signal) =>
      blockId
        ? iterateCollection(
            async (cursor) =>
              unwrap(
                await client.GET('/api/v1/supervision-blocks/{blockId}/staff', {
                  headers,
                  signal,
                  params: {
                    path: { blockId },
                    query: { limit: 99, ...(cursor ? { cursor } : {}) },
                  },
                }),
              ),
            { signal, maxPages: 10 },
          )
        : { items: [], complete: true },
  );
}

/**
 * Whether the actor may open a facilitated run: the server requires the
 * checked-in primary on the session's supervision block. Unsupervised
 * sessions are always ready; unknown state does not block, because the
 * server remains authoritative.
 */
export function useFacilitatedRunReadiness(occurrenceId: string): {
  ready: boolean;
  reason?: string;
} {
  const supervision = useSessionSupervision(occurrenceId);
  const blockId = supervision.data?.blockId ?? null;
  const staff = useSupervisionBlockStaff(blockId);
  const data = supervision.data;
  if (!data || !data.supervisionRequired) return { ready: true };
  if (!blockId) {
    return {
      ready: false,
      reason:
        'Facilitated runs open only for the checked-in primary. Establish room supervision first.',
    };
  }
  if (!staff.data) return { ready: true };
  const mine = staff.data.items.find(
    (item) => item.isActor && !item.releasedAt,
  );
  if (mine?.role === 'primary' && mine.dutyState === 'check_in') {
    return { ready: true };
  }
  return {
    ready: false,
    reason:
      mine?.role === 'primary'
        ? 'Check in for room duty before opening the facilitated run.'
        : 'Facilitated runs open only for the checked-in primary on this room. Ask the primary to open the run or take over through handoff.',
  };
}

/**
 * Room supervision for one Class session: the confirmed room, its supervision
 * block, assigned staff with duty state, staff assignment for supervision
 * managers, the actor's own duty, handoff to a checked-in backup, and learner
 * room presence. Facilitated runs open only for the checked-in primary, so
 * this panel is where that precondition is established. Sessions without a
 * supervised room show nothing unless a manager chooses to add supervision.
 */
export function ClassroomSupervisionPanel({
  occurrenceId,
  onChanged,
}: {
  occurrenceId: string;
  onChanged?: () => void;
}) {
  const { client, headers } = useScopedSdk();
  const supervision = useSessionSupervision(occurrenceId);
  const [adding, setAdding] = useState(false);
  const blockAttempt = useRef<string | undefined>(undefined);
  const createBlock = useSdkMutation<string>();

  const data = supervision.data;
  const blockId = data?.blockId ?? null;

  async function establishSupervision() {
    if (!data?.room || createBlock.pending) return;
    const room = data.room;
    blockAttempt.current ??= requestId();
    const id = blockAttempt.current;
    await createBlock.execute(
      async () => {
        unwrap(
          await client.POST('/api/v1/supervision-blocks', {
            headers,
            body: { blockId: id, eventId: data.eventId, spaceId: room.spaceId },
          }),
        );
        return `Room supervision is established for ${room.name}.`;
      },
      {
        onAccepted: () => {
          blockAttempt.current = undefined;
          void supervision.refetch();
          onChanged?.();
        },
      },
    );
  }

  if (supervision.loading || supervision.error) {
    return (
      <Panel title="Room supervision">
        <QueryState
          loading={
            supervision.loading ? 'Loading room supervision.' : undefined
          }
          error={messageOf(supervision.error)}
          onRetry={() => void supervision.refetch()}
        >
          {null}
        </QueryState>
      </Panel>
    );
  }
  if (!data) return null;
  // Adult and online sessions carry no supervision steps unless a manager
  // explicitly adds room supervision.
  const relevant = data.supervisionRequired || Boolean(blockId) || adding;
  if (!relevant) {
    return data.canManage && data.room ? (
      <div className="action-row">
        <Button type="button" variant="outline" onClick={() => setAdding(true)}>
          Add room supervision
        </Button>
      </div>
    ) : null;
  }

  return (
    <Panel
      title="Room supervision"
      description={
        data.supervisionRequired
          ? 'A facilitated run opens only when its facilitator is the checked-in primary for this room.'
          : 'Staff duty and learner room presence for this session’s room.'
      }
    >
      <div className="page-stack">
        {!data.room ? (
          <Notice tone="attention">
            This session has no confirmed room reservation. Reserve a room for
            the session before establishing supervision.
          </Notice>
        ) : !blockId ? (
          data.canManage ? (
            <div className="page-stack">
              <p>
                {data.room.name} has no supervision yet. Establish it, then
                assign a primary.
              </p>
              <div className="action-row">
                <Button
                  type="button"
                  loading={createBlock.pending}
                  disabled={createBlock.pending}
                  onClick={() => void establishSupervision()}
                >
                  Establish room supervision
                </Button>
              </div>
              <MutationNotice
                error={createBlock.error}
                refreshError={createBlock.refreshError}
              />
            </div>
          ) : (
            <Notice tone="attention">
              {data.room.name} has no supervision yet. A site supervision
              manager must establish it and assign a primary.
            </Notice>
          )
        ) : (
          <SupervisionBlockStaff
            blockId={blockId}
            roomName={data.room.name}
            canManage={data.canManage}
            onChanged={onChanged}
          />
        )}
        {createBlock.result ? <small>{createBlock.result}</small> : null}
      </div>
    </Panel>
  );
}

function SupervisionBlockStaff({
  blockId,
  roomName,
  canManage,
  onChanged,
}: {
  blockId: string;
  roomName: string;
  canManage: boolean;
  onChanged: (() => void) | undefined;
}) {
  const staff = useSupervisionBlockStaff(blockId);
  const refresh = () => {
    void staff.refetch();
    onChanged?.();
  };
  const active = (staff.data?.items ?? []).filter((item) => !item.releasedAt);
  const mine = active.find((item) => item.isActor);
  const primary = active.find((item) => item.role === 'primary');
  const canTakeOver =
    mine?.role === 'backup' &&
    mine.dutyState === 'check_in' &&
    primary?.dutyState === 'check_in';

  return (
    <div className="page-stack">
      <QueryState
        loading={staff.loading ? 'Loading supervision staff.' : undefined}
        error={messageOf(staff.error)}
        onRetry={() => void staff.refetch()}
        isEmpty={!staff.loading && active.length === 0}
        empty={
          <EmptyState
            title="No supervision staff"
            description={`No one is assigned to supervise ${roomName}.`}
          />
        }
      >
        <ul className="workspace-list">
          {active.map((item) => (
            <li key={item.supervisionStaffId}>
              <strong>{`${item.givenName} ${item.familyName}`}</strong>
              <StatusBadge>{ROLE_LABEL[item.role]}</StatusBadge>
              <StatusBadge>{dutyLabel(item.dutyState)}</StatusBadge>
              {item.isActor ? <small>You</small> : null}
            </li>
          ))}
        </ul>
      </QueryState>
      {!primary && !staff.loading ? (
        <Notice tone="attention">
          {roomName} has no primary. Learners cannot be checked into the room
          and a facilitated run cannot open until a primary is on duty.
        </Notice>
      ) : null}
      {mine ? (
        <SupervisionDutyActions
          supervisionStaffId={mine.supervisionStaffId}
          released={false}
          onRecorded={refresh}
        />
      ) : null}
      {canTakeOver && primary && mine ? (
        <RoomHandoff
          blockId={blockId}
          outgoingId={primary.supervisionStaffId}
          outgoingName={`${primary.givenName} ${primary.familyName}`}
          incomingId={mine.supervisionStaffId}
          onAccepted={refresh}
        />
      ) : null}
      {canManage ? (
        <AssignSupervisionStaff
          blockId={blockId}
          hasPrimary={Boolean(primary)}
          onAssigned={refresh}
        />
      ) : null}
      {mine?.role === 'primary' && mine.dutyState === 'check_in' ? (
        <SupervisionLearnerPresence blockId={blockId} />
      ) : null}
    </div>
  );
}

function AssignSupervisionStaff({
  blockId,
  hasPrimary,
  onAssigned,
}: {
  blockId: string;
  hasPrimary: boolean;
  onAssigned: () => void;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const personId = useId();
  const roleId = useId();
  const candidates = useSdkQuery(
    `${scopeKey}:supervision-staff-candidates:${blockId}`,
    async (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/supervision-blocks/{blockId}/staff-candidates',
              {
                headers,
                signal,
                params: {
                  path: { blockId },
                  query: { limit: 99, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { signal, maxPages: 10 },
      ),
  );
  const [assignmentId, setAssignmentId] = useState('');
  const [role, setRole] = useState<SupervisionRole>(
    hasPrimary ? 'backup' : 'primary',
  );
  const attempt = useRef<{ intent: string; id: string } | undefined>(undefined);
  const mutation = useSdkMutation<string>();
  const selected = candidates.data?.items.find(
    (item) => item.staffAssignmentId === assignmentId,
  );

  async function assign() {
    if (!selected || mutation.pending) return;
    // One supervision placement identity per exact person and role intent.
    const intent = `${selected.staffAssignmentId}:${role}`;
    if (attempt.current?.intent !== intent) {
      attempt.current = { intent, id: requestId() };
    }
    const supervisionStaffId = attempt.current.id;
    await mutation.execute(
      async () => {
        unwrap(
          await client.POST(
            '/api/v1/supervision-blocks/{blockId}/staff-assignments',
            {
              headers,
              params: { path: { blockId } },
              body: {
                assignmentId: selected.staffAssignmentId,
                personId: selected.personId,
                supervisionStaffId,
                role,
              },
            },
          ),
        );
        return `${selected.givenName} ${selected.familyName} is assigned as ${ROLE_LABEL[role].toLowerCase()}.`;
      },
      {
        onAccepted: () => {
          attempt.current = undefined;
          setAssignmentId('');
          void candidates.refetch();
          onAssigned();
        },
      },
    );
  }

  return (
    <form
      className="form-stack"
      onSubmit={(event) => {
        event.preventDefault();
        void assign();
      }}
    >
      <QueryState
        loading={candidates.loading ? 'Loading eligible staff.' : undefined}
        error={messageOf(candidates.error)}
        onRetry={() => void candidates.refetch()}
        isEmpty={!candidates.loading && !candidates.data?.items.length}
        empty={
          <Notice tone="info">
            No other staff have a current assignment and eligibility decision
            covering this session.
          </Notice>
        }
      >
        <Field label="Staff member" required>
          <Select
            id={personId}
            required
            value={assignmentId}
            disabled={mutation.pending}
            onChange={(event) => setAssignmentId(event.target.value)}
          >
            <option value="">Choose eligible staff</option>
            {candidates.data?.items.map((item) => (
              <option
                key={item.staffAssignmentId}
                value={item.staffAssignmentId}
              >
                {`${item.givenName} ${item.familyName} (${item.staffRole})`}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Supervision role" required>
          <Select
            id={roleId}
            required
            value={role}
            disabled={mutation.pending}
            onChange={(event) => setRole(event.target.value as SupervisionRole)}
          >
            {(['primary', 'backup', 'additional'] as const).map((value) => (
              <option
                key={value}
                value={value}
                disabled={value === 'primary' && hasPrimary}
              >
                {ROLE_LABEL[value]}
              </option>
            ))}
          </Select>
        </Field>
        <div className="action-row">
          <Button
            type="submit"
            loading={mutation.pending}
            disabled={!selected || mutation.pending}
          >
            Assign to room
          </Button>
        </div>
      </QueryState>
      {mutation.result ? <small>{mutation.result}</small> : null}
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
      />
    </form>
  );
}

function RoomHandoff({
  blockId,
  outgoingId,
  outgoingName,
  incomingId,
  onAccepted,
}: {
  blockId: string;
  outgoingId: string;
  outgoingName: string;
  incomingId: string;
  onAccepted: () => void;
}) {
  const { client, headers } = useScopedSdk();
  const reasonId = useId();
  const [reason, setReason] = useState('');
  const attempt = useRef<
    { newPrimaryId: string; eventId: string; requestId: string } | undefined
  >(undefined);
  const mutation = useSdkMutation<string>();

  async function accept() {
    const text = reason.trim();
    if (!text || mutation.pending) return;
    attempt.current ??= {
      newPrimaryId: requestId(),
      eventId: requestId(),
      requestId: requestId(),
    };
    const command = attempt.current;
    await mutation.execute(
      async () => {
        unwrap(
          await client.POST('/api/v1/supervision-blocks/{blockId}/handoff', {
            headers,
            params: { path: { blockId } },
            body: { outgoingId, incomingId, reason: text, ...command },
          }),
        );
        return `You are now the primary. ${outgoingName} is released.`;
      },
      {
        onAccepted: () => {
          attempt.current = undefined;
          setReason('');
          onAccepted();
        },
      },
    );
  }

  return (
    <form
      className="form-stack"
      onSubmit={(event) => {
        event.preventDefault();
        void accept();
      }}
    >
      <Field label="Reason for taking over" required>
        <Textarea
          id={reasonId}
          required
          maxLength={1000}
          value={reason}
          readOnly={mutation.pending}
          onChange={(event) => setReason(event.target.value)}
        />
      </Field>
      <div className="action-row">
        <Button
          type="submit"
          loading={mutation.pending}
          disabled={!reason.trim() || mutation.pending}
        >
          Take over as primary from {outgoingName}
        </Button>
      </div>
      {mutation.result ? <small>{mutation.result}</small> : null}
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
      />
    </form>
  );
}
