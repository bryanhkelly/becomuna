import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import {
  EventRecordingList,
  MeetingRecordingStatus,
  type EventRecording,
} from '../src/components/event-recording.js';
import { EventVideoPanel } from '../src/components/event-video-panel.js';
import { eventVideoRecording } from '../src/components/event-recording.js';
import type { MeetingRecordingControls } from '../src/lib/use-meeting-recording.js';

const dom = installTestDom();
const { cleanup, fireEvent, render } = await import('@testing-library/react');
afterEach(cleanup);
after(() => dom.window.close());

const now = Date.parse('2026-12-21T18:00:00Z');
const noCredential = () => Promise.reject(new Error('not requested'));

/** The recording hook's state, as an organizer or attendee gets it. */
function controls(
  more: Partial<MeetingRecordingControls>,
  calls: string[] = [],
): MeetingRecordingControls {
  return {
    recording: false,
    mode: null,
    canRecord: true,
    canRecordMeeting: true,
    host: 'Avery Host',
    recordsSelf: false,
    recordings: null,
    refresh: async () => {},
    change: { pending: false, error: null, refreshError: null, accepted: null },
    start: (mode: 'room' | 'host') => calls.push(`start:${mode}`),
    stop: () => calls.push('stop'),
    download: () => {},
    ...more,
  } as unknown as MeetingRecordingControls;
}

function control(
  recording: boolean,
  canRecord: boolean,
  options: { canRecordMeeting?: boolean; recordsSelf?: boolean } = {},
) {
  const calls: string[] = [];
  const view = render(
    <MeetingRecordingStatus
      recording={controls(
        {
          recording,
          mode: recording ? 'room' : null,
          canRecord,
          canRecordMeeting: options.canRecordMeeting ?? true,
          recordsSelf: options.recordsSelf ?? false,
        },
        calls,
      )}
    />,
  );
  return { calls, view };
}

void test('organizers record the host or the whole meeting, and stop; others get no control', () => {
  const idle = control(false, true);
  fireEvent.click(
    idle.view.getByRole('button', { name: 'Record only Avery Host' }),
  );
  fireEvent.click(
    idle.view.getByRole('button', { name: 'Record whole meeting' }),
  );
  assert.deepEqual(idle.calls, ['start:host', 'start:room']);
  cleanup();
  // A Class Session records only the person recording.
  const session = control(false, true, {
    canRecordMeeting: false,
    recordsSelf: true,
  });
  assert.ok(session.view.getByRole('button', { name: 'Record only me' }));
  assert.equal(
    session.view.queryByRole('button', { name: 'Record whole meeting' }),
    null,
  );
  cleanup();
  const live = control(true, true);
  fireEvent.click(live.view.getByRole('button', { name: 'Stop recording' }));
  assert.deepEqual(live.calls, ['stop']);
  cleanup();
  const attendee = control(true, false);
  assert.equal(attendee.view.queryByRole('button'), null);
});

void test('everyone who may join is told what is recorded, before the room', () => {
  const panel = (mode: 'room' | 'host', more: Record<string, unknown> = {}) =>
    render(
      <EventVideoPanel
        video={{
          meetingKind: 'native',
          canJoin: true,
          canManage: false,
          nativeAvailable: true,
          startsAt: '2026-12-21T17:50:00Z',
          endsAt: '2026-12-21T19:00:00Z',
          admissionRequired: false,
          admission: 'none',
          participation: 'participant',
          ...more,
        }}
        pending={false}
        controls={false}
        requestCredential={noCredential}
        recording={eventVideoRecording(
          controls({ recording: true, mode, canRecord: false }),
        )}
        now={now}
      />,
    );
  const room = panel('room');
  assert.ok(room.getByText(/This meeting is being recorded/));
  assert.ok(room.getByText(/you agree to be recorded/));
  cleanup();
  const host = panel('host');
  assert.ok(host.getByText(/Avery Host, the host, is being recorded/));
  assert.ok(host.getByText(/Nobody else is recorded/));
  cleanup();
  const waiting = panel('room', {
    canJoin: false,
    admissionRequired: true,
    admission: 'waiting',
  });
  assert.ok(waiting.getByText(/You are in the waiting room/));
  assert.ok(waiting.getByText(/This meeting is being recorded/));
});

void test('organizers download only finished recordings', async () => {
  const base: EventRecording = {
    recordingId: 'f3200000-0000-4000-8000-000000000145',
    state: 'available',
    startedBy: 'Avery Organizer',
    requestedAt: '2026-12-21T18:00:00Z',
    endedAt: '2026-12-21T18:20:00Z',
    durationMs: 1_140_000,
    sizeBytes: 1_048_576,
    expiresAt: '2027-03-21T18:20:00Z',
    failure: null,
    mode: 'host',
    recorded: 'Avery Host',
  };
  const downloads: string[] = [];
  const view = render(
    <EventRecordingList
      recordings={[
        base,
        {
          ...base,
          recordingId: 'f3200000-0000-4000-8000-000000000147',
          state: 'failed',
          failure: 'Storage refused the upload.',
        },
      ]}
      pending={false}
      onDownload={(id) => downloads.push(id)}
    />,
  );
  assert.ok(
    await view.findByText(
      /Only Avery Host · Started by Avery Organizer · 19 minutes · Kept until/,
    ),
  );
  assert.ok(view.getByText('Ready'));
  assert.ok(view.getByText(/Storage refused the upload\./));
  const buttons = view.getAllByRole('button', { name: 'Download' });
  assert.equal(buttons.length, 1);
  fireEvent.click(buttons[0]!);
  assert.deepEqual(downloads, ['f3200000-0000-4000-8000-000000000145']);
});

void test('an unrecorded meeting says so', async () => {
  const view = render(
    <EventRecordingList
      recordings={[]}
      pending={false}
      onDownload={() => {}}
    />,
  );
  assert.ok(await view.findByText('This meeting has not been recorded.'));
});
