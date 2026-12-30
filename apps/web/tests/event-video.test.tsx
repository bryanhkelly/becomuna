import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import {
  EventVideoPanel,
  type EventVideoStatus,
} from '../src/components/event-video-panel.js';
import {
  EventVideoParticipantList,
  type EventVideoParticipant,
  type ParticipantDecision,
} from '../src/components/event-video-participant-list.js';

const dom = installTestDom();
const { cleanup, fireEvent, render } = await import('@testing-library/react');
afterEach(cleanup);
after(() => dom.window.close());

const now = Date.parse('2026-12-21T18:00:00Z');
const earlier = '2026-12-21T17:50:00Z';
const later = '2026-12-21T19:00:00Z';
const noCredential = () => Promise.reject(new Error('not requested'));

type Status = Pick<
  EventVideoStatus,
  'meetingKind' | 'canJoin' | 'canManage' | 'nativeAvailable' | 'endsAt'
> &
  Partial<EventVideoStatus>;

function panel(
  video: Status,
  onAdd = () => {},
  onRemove = () => {},
  more: {
    onRequestAdmission?: () => void;
    onSetAdmission?: (required: boolean) => void;
  } = {},
) {
  return render(
    <EventVideoPanel
      video={{
        startsAt: earlier,
        admissionRequired: false,
        admission: 'none',
        participation: 'participant',
        ...video,
      }}
      pending={false}
      onAdd={onAdd}
      onRemove={onRemove}
      onRequestAdmission={more.onRequestAdmission ?? (() => {})}
      onSetAdmission={more.onSetAdmission ?? (() => {})}
      requestCredential={noCredential}
      now={now}
    />,
  );
}

void test('an organizer adds video only when the organization offers it', () => {
  let added = 0;
  const view = panel(
    {
      meetingKind: 'none',
      canJoin: false,
      canManage: true,
      nativeAvailable: true,
      endsAt: later,
    },
    () => {
      added += 1;
    },
  );
  fireEvent.click(view.getByRole('button', { name: 'Add online video' }));
  assert.equal(added, 1);
  cleanup();
  const unavailable = panel({
    meetingKind: 'none',
    canJoin: false,
    canManage: true,
    nativeAvailable: false,
    endsAt: later,
  });
  assert.equal(unavailable.queryByText('Online video'), null);
});

void test('an invitee sees the room when it opens and a notice before', () => {
  const open = panel({
    meetingKind: 'native',
    canJoin: true,
    canManage: false,
    nativeAvailable: true,
    endsAt: later,
  });
  assert.ok(open.getByRole('button', { name: 'Join meeting' }));
  assert.equal(
    open.queryByRole('button', { name: 'Remove online video' }),
    null,
  );
  cleanup();
  const waiting = panel({
    meetingKind: 'native',
    canJoin: false,
    canManage: false,
    nativeAvailable: true,
    startsAt: '2026-12-21T18:30:00Z',
    endsAt: later,
  });
  assert.ok(waiting.getByText(/opens 15 minutes before/));
  assert.equal(waiting.queryByRole('button', { name: 'Join meeting' }), null);
  cleanup();
  const ended = panel({
    meetingKind: 'native',
    canJoin: false,
    canManage: false,
    nativeAvailable: true,
    endsAt: '2026-12-21T17:00:00Z',
  });
  assert.ok(ended.getByText('This event has ended.'));
});

void test('an organizer removes native video; nothing shows without video', () => {
  let removed = 0;
  const view = panel(
    {
      meetingKind: 'native',
      canJoin: true,
      canManage: true,
      nativeAvailable: true,
      endsAt: later,
    },
    () => {},
    () => {
      removed += 1;
    },
  );
  fireEvent.click(view.getByRole('button', { name: 'Remove online video' }));
  assert.equal(removed, 1);
  cleanup();
  const none = panel({
    meetingKind: 'none',
    canJoin: false,
    canManage: false,
    nativeAvailable: true,
    endsAt: later,
  });
  assert.equal(none.queryByText('Online video'), null);
});

void test('a person asks to join a waiting room and sees the decision', () => {
  let asked = 0;
  const closed = {
    meetingKind: 'native',
    canJoin: false,
    canManage: false,
    nativeAvailable: true,
    endsAt: later,
    admissionRequired: true,
  } as const;
  const view = panel(closed, undefined, undefined, {
    onRequestAdmission: () => {
      asked += 1;
    },
  });
  fireEvent.click(view.getByRole('button', { name: 'Ask to join' }));
  assert.equal(asked, 1);
  cleanup();
  const waiting = panel({ ...closed, admission: 'waiting' });
  assert.ok(waiting.getByText(/You are in the waiting room/));
  assert.equal(waiting.queryByRole('button', { name: 'Ask to join' }), null);
  cleanup();
  const removed = panel({ ...closed, admission: 'removed' });
  assert.ok(removed.getByText(/removed you from this meeting/));
  assert.equal(removed.queryByRole('button', { name: 'Ask to join' }), null);
});

void test('an organizer turns the waiting room on', () => {
  const changes: boolean[] = [];
  const view = panel(
    {
      meetingKind: 'native',
      canJoin: true,
      canManage: true,
      nativeAvailable: true,
      endsAt: later,
    },
    undefined,
    undefined,
    { onSetAdmission: (required) => changes.push(required) },
  );
  fireEvent.click(view.getByRole('switch', { name: 'Waiting room' }));
  assert.deepEqual(changes, [true]);
});

function person(overrides: Partial<EventVideoParticipant>) {
  return {
    personId: 'p1',
    displayName: 'Milo Reyes',
    invited: true,
    registrationId: null,
    registrationState: null,
    admission: null,
    presenter: false,
    firstJoinedAt: null,
    lastSeenAt: null,
    connected: false,
    connectedSeconds: 0,
    ...overrides,
  } satisfies EventVideoParticipant;
}

void test('organizers let people in, make speakers, mute, remove and mark attendance', async () => {
  const decisions: [string, ParticipantDecision][] = [];
  const muted: string[] = [];
  const attendance: [string, string][] = [];
  const view = render(
    <EventVideoParticipantList
      participants={[
        person({ personId: 'p1', admission: 'waiting' }),
        person({
          personId: 'p2',
          displayName: 'Ada Lin',
          connected: true,
          firstJoinedAt: earlier,
          connectedSeconds: 600,
          registrationId: 'r2',
          registrationState: 'registered',
        }),
      ]}
      pending={false}
      onDecide={(id, decision) => decisions.push([id, decision])}
      onMute={(id) => muted.push(id)}
      onAttendance={(id, state) => attendance.push([id, state])}
    />,
  );
  assert.ok(await view.findByText('Waiting'));
  assert.ok(view.getByText(/In the meeting 10 minutes/));
  fireEvent.click(view.getByRole('button', { name: 'Let in' }));
  fireEvent.click(view.getByRole('button', { name: 'Make speaker' }));
  fireEvent.click(view.getByRole('button', { name: 'Mute' }));
  fireEvent.click(view.getAllByRole('button', { name: 'Remove' })[1]!);
  fireEvent.click(view.getByRole('button', { name: 'Attended' }));
  assert.deepEqual(decisions, [
    ['p1', { state: 'admitted', presenter: false }],
    ['p2', { state: 'admitted', presenter: true }],
    ['p2', { state: 'removed', presenter: false }],
  ]);
  assert.deepEqual(muted, ['p2']);
  assert.deepEqual(attendance, [['r2', 'attended']]);
});
