import {
  Button,
  CheckboxField,
  DisclosureSection,
  Field,
  Input,
  Notice,
  Panel,
  RecordFacts,
  Select,
  Stack,
  StatusBadge,
  Textarea,
  type RecordFact,
} from '@becomuna/brentwood';
import { useEffect, useState } from 'react';
import { unwrap } from '../lib/api.js';
import { formatTime } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import {
  connectionLabels,
  equipmentLabels,
  needsAbsenceReason,
  reportText,
  useWaitingMarks,
  type MarkState,
  type RoomLearner,
  type SessionRoom,
  type SessionRooms,
  type useSessionRooms,
} from '../lib/session-rooms.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useVisibleRefresh } from '../lib/use-visible-refresh.js';
import { ClassroomPollResults } from './classroom-poll-results.js';
import { HeldSessionForm, wasNeverOpened } from './held-session-form.js';
import { MutationNotice } from './mutation-notice.js';
import { SessionTeachingStaff } from './session-teaching-staff.js';

const markLabels: readonly (readonly [MarkState, string])[] = [
  ['present', 'Present'],
  ['late', 'Late'],
  ['absent', 'Absent'],
];
const stateLabels: Record<string, string> = {
  present: 'Present',
  late: 'Late',
  absent: 'Absent',
  partial: 'Partial',
  excused: 'Excused',
};

type Rooms = ReturnType<typeof useSessionRooms>;
type Waiting = ReturnType<typeof useWaitingMarks>;

/**
 * The rooms of one class session, for whoever leads it and for whoever runs a
 * room. Connection and equipment are what a person in the room reported, with
 * the time; nothing here says a room is on a call.
 */
export function SessionRoomsPanel({
  occurrenceId,
  rooms,
  onAttendanceRecorded,
  onHeld,
}: {
  occurrenceId: string;
  rooms: Rooms;
  onAttendanceRecorded?: () => void;
  /** Rereads the page after a session was recorded as held. */
  onHeld?: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const { data } = rooms;
  const waiting = useWaitingMarks(
    occurrenceId,
    rooms.refetch,
    onAttendanceRecorded,
  );
  const runsRoom = Boolean(
    data?.rooms.some((room) => room.staff.some((person) => person.isActor)),
  );
  const live = data?.state === 'scheduled' || data?.state === 'in_progress';
  const contact = async () => {
    await client.POST('/api/v1/class-sessions/{occurrenceId}/room-contact', {
      headers,
      params: { path: { occurrenceId } },
    });
  };
  const inContact = runsRoom && live;
  useEffect(() => {
    if (inContact) void contact().catch(() => undefined);
    // Once when the page opens; the timer below repeats it.
  }, [inContact, occurrenceId]);
  useVisibleRefresh(inContact, contact, 30_000);

  if (!data) return null;
  const hasRooms = data.rooms.length > 0;
  const unsent = waiting.marks.filter((mark) => !mark.problem).length;
  const online = data.learners.filter(
    (learner) => learner.placed && !learner.spaceId,
  );
  const unplaced = data.learners.filter((learner) => !learner.placed);
  return (
    <Stack gap="standard">
      {rooms.unreached ? (
        <Notice tone="attention" announcement="polite">
          Becomuna cannot be reached right now. You are looking at what was
          known at {formatTime(data.readAt)}. Attendance you mark is kept on
          this device and sent when the connection is back.
        </Notice>
      ) : null}
      {unsent ? (
        <Notice tone="attention" announcement="polite">
          {unsent === 1
            ? '1 attendance mark is waiting to be sent. '
            : `${unsent} attendance marks are waiting to be sent. `}
          Stay signed in on this device until this message goes away.{' '}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void waiting.send()}
          >
            Send now
          </Button>
        </Notice>
      ) : null}
      {data.role === 'lead' && hasRooms && unplaced.length > 0 ? (
        <Notice tone="info">
          {unplaced.length === 1
            ? '1 learner has no room yet. '
            : `${unplaced.length} learners have no room yet. `}
          Choose their rooms under &quot;Where learners sit&quot;.
        </Notice>
      ) : null}
      {wasNeverOpened(data) ? (
        <HeldSessionForm
          session={data}
          onRecorded={async () => {
            await Promise.all([rooms.refetch(), onHeld?.()]);
          }}
        />
      ) : null}
      {data.role === 'lead' ? (
        <SessionTeachingStaff
          occurrenceId={occurrenceId}
          open={live}
          onChanged={rooms.refetch}
        />
      ) : null}
      {data.rooms.map((room) => (
        <RoomPanel
          key={room.spaceId}
          occurrenceId={occurrenceId}
          session={data}
          room={room}
          waiting={waiting}
          live={live}
          refetch={rooms.refetch}
        />
      ))}
      {data.role === 'lead' && live && hasRooms && data.learners.length > 0 ? (
        <LearnerPlaces
          occurrenceId={occurrenceId}
          session={data}
          online={online}
          refetch={rooms.refetch}
        />
      ) : null}
      {hasRooms ? (
        <>
          <RoomAnswers session={data} />
          <RoomMessages
            occurrenceId={occurrenceId}
            session={data}
            refetch={rooms.refetch}
          />
        </>
      ) : data.role === 'lead' && !data.teaches ? (
        <Notice tone="info">
          No room is reserved for this session. Reserve one on the class page to
          put somebody in charge of it.
        </Notice>
      ) : null}
    </Stack>
  );
}

function RoomPanel({
  occurrenceId,
  session,
  room,
  waiting,
  live,
  refetch,
}: {
  occurrenceId: string;
  session: SessionRooms;
  room: SessionRoom;
  waiting: Waiting;
  live: boolean;
  refetch: () => Promise<void>;
}) {
  const [open, setOpen] = useState<'report' | 'staff'>();
  const learners = session.learners.filter(
    (learner) => learner.spaceId === room.spaceId,
  );
  const facts: RecordFact[] = [
    {
      label: 'Who runs this room',
      value: room.staff.length
        ? room.staff.map((person) => (
            <span key={person.id}>
              {person.name}
              {person.isActor
                ? ' (you)'
                : person.recentlySeen
                  ? ', has this page open'
                  : person.lastContactAt
                    ? `, last had this page open at ${formatTime(person.lastContactAt)}`
                    : ', has not opened this page yet'}
              .{' '}
            </span>
          ))
        : 'Nobody yet',
    },
    {
      label: 'Learners',
      value: room.attendanceShown
        ? `${room.expected} expected, ${room.present} here, ${room.expected - room.marked} not marked`
        : `${room.expected} expected`,
    },
    {
      label: 'Connection to the class',
      value: reportText(room.connection, connectionLabels),
    },
    {
      label: 'Equipment',
      value: reportText(room.equipment, equipmentLabels),
    },
  ];
  const toggle = (next: 'report' | 'staff') =>
    setOpen((current) => (current === next ? undefined : next));
  return (
    <Panel
      title={room.name}
      description={room.siteName}
      actions={
        room.helpAskedAt ? (
          <StatusBadge tone="danger">
            {`Asked for help at ${formatTime(room.helpAskedAt)}`}
          </StatusBadge>
        ) : undefined
      }
    >
      <Stack gap="standard">
        <RecordFacts items={facts} columns={2} label={`${room.name} now`} />
        {room.attendanceShown ? (
          <RoomAttendance
            session={session}
            room={room}
            learners={learners}
            waiting={waiting}
          />
        ) : session.role === 'lead' ? null : (
          <Notice tone="info">
            The learners of this room appear here from the day before the
            session, and only while you are approved to run a room for this
            class.
          </Notice>
        )}
        <div className="action-row">
          <Button
            type="button"
            variant="secondary"
            aria-expanded={open === 'report'}
            onClick={() => toggle('report')}
          >
            Report on this room
          </Button>
          {session.canPlaceStaff && live ? (
            <Button
              type="button"
              variant="outline"
              aria-expanded={open === 'staff'}
              onClick={() => toggle('staff')}
            >
              {room.staff.length
                ? 'Change who runs this room'
                : 'Choose who runs this room'}
            </Button>
          ) : null}
        </div>
        {open === 'report' ? (
          <RoomReport
            occurrenceId={occurrenceId}
            room={room}
            refetch={refetch}
          />
        ) : null}
        {open === 'staff' ? (
          <RoomStaff
            occurrenceId={occurrenceId}
            room={room}
            refetch={refetch}
          />
        ) : null}
      </Stack>
    </Panel>
  );
}

function RoomAttendance({
  session,
  room,
  learners,
  waiting,
}: {
  session: SessionRooms;
  room: SessionRoom;
  learners: readonly RoomLearner[];
  waiting: Waiting;
}) {
  const [away, setAway] = useState<{ id: string; reason: string }>();
  if (!learners.length)
    return <p>No learners are placed in this room for this session.</p>;
  if (!session.attendanceOpen)
    return (
      <Stack gap="compact">
        <p>
          {session.state === 'scheduled'
            ? 'Attendance opens when the class session is opened.'
            : 'Attendance for this session is closed.'}
        </p>
        <ul className="workspace-list" aria-label={`Learners in ${room.name}`}>
          {learners.map((learner) => (
            <li key={learner.classEnrollmentId}>
              {learner.name}
              {learner.attendance
                ? `: ${stateLabels[learner.attendance.state] ?? learner.attendance.state}`
                : ''}
            </li>
          ))}
        </ul>
      </Stack>
    );
  const save = (learner: RoomLearner, state: MarkState, reason?: string) => {
    if (!learner.participantId) return;
    waiting.mark({
      participantId: learner.participantId,
      expectedHead: learner.attendance?.revisionId ?? null,
      state,
      ...(session.deliveryMode === 'facilitated' && session.runId
        ? { runId: session.runId }
        : {}),
      ...(reason ? { explanation: reason } : {}),
    });
    setAway(undefined);
  };
  return (
    <Stack gap="compact">
      <ul className="workspace-list" aria-label={`Attendance in ${room.name}`}>
        {learners.map((learner) => {
          const held = waiting.marks.find(
            (mark) => mark.participantId === learner.participantId,
          );
          const chosen = held?.problem
            ? undefined
            : (held?.next?.state ?? held?.state);
          const current = chosen ?? learner.attendance?.state;
          return (
            <li key={learner.classEnrollmentId}>
              <strong>{learner.name}</strong>
              <span>
                {chosen
                  ? `${stateLabels[chosen]}, waiting to be sent`
                  : current
                    ? `${stateLabels[current] ?? current}, saved`
                    : 'Not marked'}
              </span>
              {held?.problem ? (
                <Notice
                  tone="danger"
                  announcement="polite"
                  onDismiss={() => waiting.dismiss(held.participantId)}
                  dismissLabel="Put this aside"
                >
                  {`Marked ${stateLabels[held.state] ?? held.state}, but this was not saved. ${held.problem}`}
                </Notice>
              ) : null}
              <div
                className="action-row"
                role="group"
                aria-label={`Mark ${learner.name}`}
              >
                {markLabels.map(([state, label]) => (
                  <Button
                    key={state}
                    type="button"
                    size="sm"
                    variant={current === state ? 'outline-selected' : 'outline'}
                    aria-pressed={current === state}
                    disabled={!learner.participantId || !learner.canMark}
                    onClick={() => {
                      if (current === state) return;
                      if (needsAbsenceReason(state))
                        setAway({ id: learner.classEnrollmentId, reason: '' });
                      else save(learner, state);
                    }}
                  >
                    {label}
                  </Button>
                ))}
              </div>
              {away?.id === learner.classEnrollmentId ? (
                <Stack gap="compact">
                  <Field label={`Why ${learner.name} is away`} required>
                    <Input
                      value={away.reason}
                      maxLength={500}
                      onChange={(event) =>
                        setAway({ ...away, reason: event.target.value })
                      }
                    />
                  </Field>
                  <div className="action-row">
                    <Button
                      type="button"
                      size="sm"
                      disabled={!away.reason.trim()}
                      onClick={() =>
                        save(learner, 'absent', away.reason.trim())
                      }
                    >
                      Save as absent
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setAway(undefined)}
                    >
                      Cancel
                    </Button>
                  </div>
                </Stack>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Stack>
  );
}

type UpdateBody = {
  spaceId: string | null;
  connection?: 'connected' | 'unstable' | 'lost' | 'not_used';
  equipment?: 'working' | 'problem';
  needsHelp?: boolean;
  note?: string;
};

function useRoomUpdate(occurrenceId: string, refetch: () => Promise<void>) {
  const { client, headers } = useScopedSdk();
  const mutation = useSdkMutation<string>();
  const send = (body: UpdateBody, onAccepted: () => void) =>
    mutation.execute(
      async (updateId) =>
        unwrap(
          await client.POST(
            '/api/v1/class-sessions/{occurrenceId}/room-updates',
            {
              headers,
              params: { path: { occurrenceId } },
              body: { updateId, ...body },
            },
          ),
        ).updateId,
      { intent: JSON.stringify(body), onAccepted, refresh: [refetch] },
    );
  return { mutation, send };
}

function RoomReport({
  occurrenceId,
  room,
  refetch,
}: {
  occurrenceId: string;
  room: SessionRoom;
  refetch: () => Promise<void>;
}) {
  const { mutation, send } = useRoomUpdate(occurrenceId, refetch);
  const [connection, setConnection] = useState('');
  const [equipment, setEquipment] = useState('');
  const [help, setHelp] = useState(Boolean(room.helpAskedAt));
  const [note, setNote] = useState('');
  const helpChanged = help !== Boolean(room.helpAskedAt);
  const ready = connection || equipment || note.trim() || helpChanged;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready || mutation.pending) return;
        void send(
          {
            spaceId: room.spaceId,
            ...(connection
              ? {
                  connection: connection as NonNullable<
                    UpdateBody['connection']
                  >,
                }
              : {}),
            ...(equipment
              ? {
                  equipment: equipment as NonNullable<UpdateBody['equipment']>,
                }
              : {}),
            ...(helpChanged ? { needsHelp: help } : {}),
            ...(note.trim() ? { note: note.trim() } : {}),
          },
          () => {
            setConnection('');
            setEquipment('');
            setNote('');
          },
        );
      }}
    >
      <Stack gap="standard">
        <Field
          label="Connection to the class"
          description="What you see in the room: the call, the shared screen and the sound."
        >
          <Select
            value={connection}
            onChange={(event) => setConnection(event.target.value)}
          >
            <option value="">No change to report</option>
            {Object.entries(connectionLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Equipment">
          <Select
            value={equipment}
            onChange={(event) => setEquipment(event.target.value)}
          >
            <option value="">No change to report</option>
            {Object.entries(equipmentLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <CheckboxField
          label="This room needs help"
          checked={help}
          onChange={(event) => setHelp(event.target.checked)}
        />
        <Field
          label="Note"
          description="Everyone running this session can read it. Do not write anything private about a learner."
        >
          <Textarea
            value={note}
            maxLength={500}
            onChange={(event) => setNote(event.target.value)}
          />
        </Field>
        <MutationNotice
          error={mutation.error}
          refreshError={mutation.refreshError}
          accepted={mutation.accepted ? 'Report saved.' : null}
        />
        <Button type="submit" loading={mutation.pending} disabled={!ready}>
          Save report
        </Button>
      </Stack>
    </form>
  );
}

function RoomStaff({
  occurrenceId,
  room,
  refetch,
}: {
  occurrenceId: string;
  room: SessionRoom;
  refetch: () => Promise<void>;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const choices = useSdkQuery(
    `${scopeKey}:session-room-staff-choices:${occurrenceId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/class-sessions/{occurrenceId}/room-staff-choices',
          { headers, signal, params: { path: { occurrenceId } } },
        ),
      ),
  );
  const place = useSdkMutation<{
    laterPlaced: number | null;
    laterLeft: number | null;
  }>('place');
  const end = useSdkMutation<string>('end');
  const [personId, setPersonId] = useState('');
  const [replaces, setReplaces] = useState(room.staff[0]?.id ?? '');
  const [reason, setReason] = useState('');
  const [acceptBusy, setAcceptBusy] = useState(false);
  const [later, setLater] = useState(false);
  const person = choices.data?.items.find((item) => item.personId === personId);
  const leaving = room.staff.find((item) => item.id === replaces);
  const ready =
    person &&
    !person.needsApproval &&
    (!person.busy || acceptBusy) &&
    (!leaving || reason.trim());
  const refresh = [refetch, choices.refetch];
  const result = place.result;
  return (
    <Stack gap="standard">
      {choices.error != null ? (
        <Notice tone="danger">
          The people who can run a room could not be loaded.{' '}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void choices.refetch()}
          >
            Try again
          </Button>
        </Notice>
      ) : null}
      {room.staff.length ? (
        <Field label="What is changing">
          <Select
            value={replaces}
            onChange={(event) => setReplaces(event.target.value)}
          >
            {room.staff.map((item) => (
              <option key={item.id} value={item.id}>
                Someone takes over from {item.name}
              </option>
            ))}
            <option value="">Someone joins this room as well</option>
          </Select>
        </Field>
      ) : null}
      <Field label="Person" required>
        <Select
          value={personId}
          disabled={!choices.data}
          onChange={(event) => {
            setPersonId(event.target.value);
            setAcceptBusy(false);
          }}
        >
          <option value="">
            {choices.loading ? 'Loading people' : 'Choose a person'}
          </option>
          {(choices.data?.items ?? [])
            .filter(
              (item) =>
                !room.staff.some((staff) => staff.personId === item.personId),
            )
            .map((item) => (
              <option key={item.personId} value={item.personId}>
                {item.name}
                {item.needsApproval
                  ? ' (not approved to supervise rooms)'
                  : item.busy
                    ? ' (booked at this time)'
                    : ''}
              </option>
            ))}
        </Select>
      </Field>
      {choices.data && choices.data.items.length === 0 ? (
        <Notice tone="info">
          Nobody else can run a room yet. Give someone the Room facilitator role
          and a place on this program&apos;s staff first.
        </Notice>
      ) : null}
      {choices.data && !choices.data.complete ? (
        <Notice tone="info">Only the first 200 people are listed.</Notice>
      ) : null}
      {person?.needsApproval ? (
        <Notice tone="attention">
          This class may have learners under 18, so {person.name} must be
          approved to supervise rooms first. Approve them on their profile.
        </Notice>
      ) : null}
      {person?.busy && !person.needsApproval ? (
        <CheckboxField
          label={`${person.name} is booked for something else then. Place them anyway.`}
          checked={acceptBusy}
          onChange={(event) => setAcceptBusy(event.target.checked)}
        />
      ) : null}
      {leaving ? (
        <Field label="Reason" required>
          <Input
            value={reason}
            maxLength={500}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
      ) : null}
      <CheckboxField
        label="Do the same in later sessions of this class in this room"
        checked={later}
        onChange={(event) => setLater(event.target.checked)}
      />
      <MutationNotice
        error={place.error}
        refreshError={place.refreshError}
        accepted={
          place.accepted
            ? `Saved. They were sent a message.${
                result?.laterPlaced
                  ? ` Also placed in ${result.laterPlaced} later sessions.`
                  : ''
              }${
                result?.laterLeft
                  ? ` ${result.laterLeft} later sessions were left as they are, because they are booked, not approved or already have somebody.`
                  : ''
              }`
            : null
        }
      />
      <div className="action-row">
        <Button
          type="button"
          loading={place.pending}
          disabled={!ready || end.pending}
          onClick={() => {
            const body = {
              spaceId: room.spaceId,
              personId,
              ...(leaving
                ? { replaces: leaving.id, reason: reason.trim() }
                : {}),
              ...(acceptBusy ? { acceptBusy } : {}),
              ...(later ? { laterSessions: later } : {}),
            };
            void place.execute(
              async (placementId) =>
                unwrap(
                  await client.POST(
                    '/api/v1/class-sessions/{occurrenceId}/room-staff',
                    {
                      headers,
                      params: { path: { occurrenceId } },
                      body: { placementId, ...body },
                    },
                  ),
                ),
              {
                intent: JSON.stringify(body),
                onAccepted: () => {
                  setPersonId('');
                  setReplaces('');
                  setReason('');
                },
                refresh,
              },
            );
          }}
        >
          {leaving ? 'Hand this room over' : 'Place in this room'}
        </Button>
        {leaving ? (
          <Button
            type="button"
            variant="outline"
            loading={end.pending}
            disabled={!reason.trim() || place.pending}
            onClick={() =>
              void end.execute(
                async () =>
                  unwrap(
                    await client.POST(
                      '/api/v1/class-sessions/{occurrenceId}/room-staff/{placementId}/end',
                      {
                        headers,
                        params: {
                          path: { occurrenceId, placementId: leaving.id },
                        },
                        body: { reason: reason.trim() },
                      },
                    ),
                  ).placementId,
                {
                  onAccepted: () => {
                    setReplaces('');
                    setReason('');
                  },
                  refresh,
                },
              )
            }
          >
            Remove {leaving.name} without a replacement
          </Button>
        ) : null}
      </div>
      <MutationNotice
        error={end.error}
        refreshError={end.refreshError}
        accepted={end.accepted ? 'They no longer run this room.' : null}
      />
    </Stack>
  );
}

function LearnerPlaces({
  occurrenceId,
  session,
  online,
  refetch,
}: {
  occurrenceId: string;
  session: SessionRooms;
  online: readonly RoomLearner[];
  refetch: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const mutation = useSdkMutation<unknown>();
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [target, setTarget] = useState('');
  const roomName = (learner: RoomLearner) =>
    learner.spaceId
      ? (session.rooms.find((room) => room.spaceId === learner.spaceId)?.name ??
        'Another room')
      : learner.placed
        ? 'Joins online'
        : 'No room yet';
  const move = () => {
    const body = {
      spaceId: target === 'online' ? null : target,
      classEnrollmentIds: [...chosen],
    };
    void mutation.execute(
      async () =>
        unwrap(
          await client.PUT(
            '/api/v1/class-sessions/{occurrenceId}/learner-rooms',
            { headers, params: { path: { occurrenceId } }, body },
          ),
        ),
      {
        intent: JSON.stringify(body),
        onAccepted: () => setChosen([]),
        refresh: [refetch],
      },
    );
  };
  return (
    <DisclosureSection
      title="Where learners sit"
      headingLevel="h3"
      collapsedSummary={[
        ...session.rooms.map((room) => `${room.name}: ${room.expected}`),
        ...(online.length ? [`Online: ${online.length}`] : []),
      ].join('. ')}
    >
      <Stack gap="standard">
        <p>
          A learner keeps the same room in the next sessions of this class until
          you move them.
        </p>
        {session.unnamedLearners ? (
          <p>
            {session.unnamedLearners === 1
              ? '1 more learner is not listed, because you do not have access to their record. The instructor can choose their room.'
              : `${session.unnamedLearners} more learners are not listed, because you do not have access to their records. The instructor can choose their rooms.`}
          </p>
        ) : null}
        <div role="group" aria-label="Learners to move">
          {session.learners.map((learner) => (
            <CheckboxField
              key={learner.classEnrollmentId}
              label={learner.name}
              description={roomName(learner)}
              checked={chosen.includes(learner.classEnrollmentId)}
              onChange={(event) =>
                setChosen((current) =>
                  event.target.checked
                    ? [...current, learner.classEnrollmentId]
                    : current.filter((id) => id !== learner.classEnrollmentId),
                )
              }
            />
          ))}
        </div>
        <Field label="Move them to">
          <Select
            value={target}
            onChange={(event) => setTarget(event.target.value)}
          >
            <option value="">Choose a place</option>
            {session.rooms.map((room) => (
              <option key={room.spaceId} value={room.spaceId}>
                {room.name}, {room.siteName}
                {room.capacity === null ? '' : ` (${room.capacity} places)`}
              </option>
            ))}
            {session.deliveryMode === 'blended' ? (
              <option value="online">They join online</option>
            ) : null}
          </Select>
        </Field>
        <MutationNotice
          error={mutation.error}
          refreshError={mutation.refreshError}
          accepted={mutation.accepted ? 'Their places are saved.' : null}
        />
        <Button
          type="button"
          loading={mutation.pending}
          disabled={!chosen.length || !target}
          onClick={move}
        >
          Save places
        </Button>
      </Stack>
    </DisclosureSection>
  );
}

function RoomAnswers({ session }: { session: SessionRooms }) {
  const activities = session.activities.filter(
    (activity) => activity.places.length > 0,
  );
  if (!activities.length) return null;
  const placeName = (spaceId: string | null) =>
    spaceId
      ? (session.rooms.find((room) => room.spaceId === spaceId)?.name ?? 'Room')
      : 'Online or no room yet';
  return (
    <DisclosureSection
      title={
        session.role === 'lead'
          ? 'Answers in each room'
          : 'Answers in your room'
      }
      headingLevel="h3"
      collapsedSummary={`${activities[0]?.title}: ${activities[0]?.places
        .map(
          (place) =>
            `${placeName(place.spaceId)} ${place.answered} of ${place.expected}`,
        )
        .join(', ')}`}
    >
      <Stack gap="standard">
        {activities.map((activity) => (
          <section key={activity.id} aria-label={activity.title}>
            <RecordFacts
              label={activity.title}
              columns={2}
              items={[
                {
                  label: 'Activity',
                  value: `${activity.title} (${activity.closedAt ? 'closed' : 'open'})`,
                },
                ...activity.places.map((place) => ({
                  id: place.spaceId ?? 'online',
                  label: placeName(place.spaceId),
                  value: `${place.answered} of ${place.expected} answered`,
                })),
              ]}
            />
            {activity.options.length
              ? activity.places
                  .filter((place) => place.answered > 0)
                  .map((place) => (
                    <div key={place.spaceId ?? 'online'}>
                      <p>{placeName(place.spaceId)}</p>
                      <ClassroomPollResults
                        results={activity.options.map((option, index) => ({
                          option,
                          count: place.counts[index] ?? 0,
                        }))}
                        total={Math.max(1, place.answered)}
                      />
                    </div>
                  ))
              : null}
          </section>
        ))}
      </Stack>
    </DisclosureSection>
  );
}

function RoomMessages({
  occurrenceId,
  session,
  refetch,
}: {
  occurrenceId: string;
  session: SessionRooms;
  refetch: () => Promise<void>;
}) {
  const { mutation, send } = useRoomUpdate(occurrenceId, refetch);
  const [note, setNote] = useState('');
  const [spaceId, setSpaceId] = useState('');
  const roomName = (id: string | null) =>
    id
      ? (session.rooms.find((room) => room.spaceId === id)?.name ??
        'Another room')
      : 'All rooms';
  const said = (update: SessionRooms['updates'][number]) =>
    [
      update.connection
        ? `Connection: ${connectionLabels[update.connection] ?? update.connection}`
        : null,
      update.equipment
        ? `Equipment: ${equipmentLabels[update.equipment] ?? update.equipment}`
        : null,
      update.needsHelp === true ? 'Asked for help' : null,
      update.needsHelp === false ? 'Help no longer needed' : null,
      update.note,
    ]
      .filter(Boolean)
      .join('. ');
  return (
    <Panel
      title="Messages between rooms"
      description="Reports and notes from this session, newest first. Only the people running it can read them."
    >
      <Stack gap="standard">
        {session.updates.length ? (
          <ul className="workspace-list" aria-label="Reports and notes">
            {session.updates.map((update) => (
              <li key={update.id}>
                <strong>{`${roomName(update.spaceId)}, ${formatTime(update.at)}`}</strong>
                <span>{said(update)}</span>
                <span>{update.by}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p>Nothing has been reported yet.</p>
        )}
        {session.updates.length >= 50 ? (
          <p>Only the latest 50 are shown.</p>
        ) : null}
        {session.role === 'lead' ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!note.trim() || mutation.pending) return;
              void send({ spaceId: spaceId || null, note: note.trim() }, () =>
                setNote(''),
              );
            }}
          >
            <Stack gap="standard">
              <Field label="Send a note to">
                <Select
                  value={spaceId}
                  onChange={(event) => setSpaceId(event.target.value)}
                >
                  <option value="">All rooms</option>
                  {session.rooms.map((room) => (
                    <option key={room.spaceId} value={room.spaceId}>
                      {room.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Note" required>
                <Textarea
                  value={note}
                  maxLength={500}
                  onChange={(event) => setNote(event.target.value)}
                />
              </Field>
              <MutationNotice
                error={mutation.error}
                refreshError={mutation.refreshError}
                accepted={mutation.accepted ? 'Note sent.' : null}
              />
              <Button
                type="submit"
                variant="secondary"
                loading={mutation.pending}
                disabled={!note.trim()}
              >
                Send note
              </Button>
            </Stack>
          </form>
        ) : null}
      </Stack>
    </Panel>
  );
}
