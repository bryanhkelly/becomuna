import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import {
  EventOnlineMeeting,
  EventOnlineSettings,
  eventOnlineLabel,
  eventVideoAudience,
} from '../src/components/event-online.js';
import type { EventVideoStatus } from '../src/components/event-video-panel.js';
import type {
  EventMeetingLink,
  EventOnlineMode,
} from '../src/lib/use-event-online.js';

const dom = installTestDom();
const { cleanup, fireEvent, render } = await import('@testing-library/react');
afterEach(cleanup);
after(() => dom.window.close());

const now = Date.parse('2026-12-21T18:00:00Z');
const noCredential = () => Promise.reject(new Error('not requested'));

function status(more: Partial<EventVideoStatus> = {}): EventVideoStatus {
  return {
    meetingKind: 'none',
    canJoin: false,
    canManage: true,
    nativeAvailable: true,
    startsAt: '2026-12-21T17:50:00Z',
    endsAt: '2026-12-21T19:00:00Z',
    admissionRequired: false,
    admission: 'none',
    participation: 'presenter',
    ...more,
  };
}

const editableLink: EventMeetingLink = { url: null, canEdit: true };

function settings(
  mode: EventOnlineMode,
  video: EventVideoStatus | null,
  link: EventMeetingLink | null,
  onChoose: (mode: EventOnlineMode, url?: string) => void = () => {},
  onSetAdmission: (required: boolean) => void = () => {},
) {
  return render(
    <EventOnlineSettings
      mode={mode}
      video={video}
      link={link}
      audience="Invited and registered people"
      pending={false}
      onChoose={onChoose}
      onSetAdmission={onSetAdmission}
      participants={<p>People list</p>}
    />,
  );
}

function choose(view: ReturnType<typeof render>, value: EventOnlineMode) {
  fireEvent.change(view.getByLabelText('Online meeting'), {
    target: { value },
  });
}

void test('an organizer chooses Becomuna video, a link or neither', async () => {
  const chosen: [EventOnlineMode, string | undefined][] = [];
  const view = settings('none', status(), editableLink, (mode, url) =>
    chosen.push([mode, url]),
  );
  const save = await view.findByRole('button', { name: 'Save' });
  // Nothing changed yet.
  assert.equal((save as HTMLButtonElement).disabled, true);
  choose(view, 'native');
  assert.ok(view.getByText(/join from 15 minutes before the event starts/));
  fireEvent.click(view.getByRole('button', { name: 'Save' }));
  choose(view, 'link');
  const address = view.getByLabelText('Meeting address');
  fireEvent.change(address, { target: { value: 'http://insecure.test' } });
  // Save stays available and explains the address on the field.
  fireEvent.click(view.getByRole('button', { name: 'Save' }));
  assert.ok(view.getByText('Enter an address that starts with https://'));
  assert.equal(chosen.length, 1);
  fireEvent.change(address, {
    target: { value: ' https://meet.example.test/room ' },
  });
  fireEvent.click(view.getByRole('button', { name: 'Save' }));
  assert.deepEqual(chosen, [
    ['native', undefined],
    ['link', 'https://meet.example.test/room'],
  ]);
});

void test('Becomuna video is offered only where the organization has it', async () => {
  const off = settings(
    'none',
    status({ nativeAvailable: false }),
    editableLink,
  );
  const option = await off.findByRole('option', { name: 'Becomuna video' });
  assert.equal((option as HTMLOptionElement).disabled, true);
  assert.ok(off.getByText(/Becomuna video is off for this organization/));
  cleanup();
  const other = settings(
    'none',
    status({ meetingKind: 'external' }),
    editableLink,
  );
  assert.ok(other.getByText(/meeting from a connected service/));
  assert.equal(
    (other.getByRole('option', { name: 'Becomuna video' }) as HTMLOptionElement)
      .disabled,
    true,
  );
});

void test('with Becomuna video the organizer keeps a waiting room and sees people', async () => {
  const required: boolean[] = [];
  const view = settings(
    'native',
    status({ meetingKind: 'native' }),
    editableLink,
    () => {},
    (value) => required.push(value),
  );
  assert.ok(await view.findByText('People list'));
  fireEvent.click(view.getByLabelText('Waiting room'));
  assert.deepEqual(required, [true]);
  cleanup();
  const link = settings('link', status(), {
    url: 'https://meet.example.test/room',
    canEdit: true,
  });
  assert.equal(link.queryByText('People list'), null);
  assert.equal(link.queryByLabelText('Waiting room'), null);
  assert.equal(
    (link.getByLabelText('Meeting address') as HTMLInputElement).value,
    'https://meet.example.test/room',
  );
});

void test('the overview shows the meeting, not its settings', () => {
  const video = render(
    <EventOnlineMeeting
      mode="native"
      video={status({ meetingKind: 'native', canJoin: true })}
      link={null}
      open
      pending={false}
      requestCredential={noCredential}
      onRequestAdmission={() => {}}
      onSetUp={() => {}}
      now={now}
    />,
  );
  assert.ok(video.getByRole('button', { name: 'Join meeting' }));
  assert.equal(video.queryByLabelText('Waiting room'), null);
  assert.equal(
    video.queryByRole('button', { name: 'Remove online video' }),
    null,
  );
  cleanup();
  const link = render(
    <EventOnlineMeeting
      mode="link"
      video={null}
      link={{ url: 'https://meet.example.test/room', canEdit: false }}
      open
      pending={false}
      requestCredential={noCredential}
      onRequestAdmission={() => {}}
    />,
  );
  assert.equal(
    link.getByRole('link', { name: 'Join meeting' }).getAttribute('href'),
    'https://meet.example.test/room',
  );
  cleanup();
  let setUp = 0;
  const none = render(
    <EventOnlineMeeting
      mode="none"
      video={status()}
      link={editableLink}
      open
      pending={false}
      requestCredential={noCredential}
      onRequestAdmission={() => {}}
      onSetUp={() => {
        setUp += 1;
      }}
    />,
  );
  fireEvent.click(none.getByRole('button', { name: 'Set up online meeting' }));
  assert.equal(setUp, 1);
  cleanup();
  // Someone who cannot change it sees nothing when there is no meeting.
  const attendee = render(
    <EventOnlineMeeting
      mode="none"
      video={null}
      link={null}
      open
      pending={false}
      requestCredential={noCredential}
      onRequestAdmission={() => {}}
    />,
  );
  assert.equal(attendee.queryByText('Online meeting'), null);
});

void test('facts and audience read as people say them', () => {
  assert.equal(eventOnlineLabel('native'), 'Becomuna video');
  assert.equal(eventOnlineLabel('link'), 'Meeting link');
  assert.equal(eventOnlineLabel('none'), 'None');
  assert.match(eventVideoAudience('members'), /People of the organization/);
  assert.match(eventVideoAudience('public'), /signed in/);
  assert.equal(eventVideoAudience('invited'), 'Invited and registered people');
});
