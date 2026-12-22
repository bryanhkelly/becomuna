import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import {
  EventRecordingList,
  type EventRecording,
} from '../src/components/event-recording.js';
import {
  EventVideoPanel,
  type EventVideoRecording,
  type EventVideoStatus,
} from '../src/components/event-video-panel.js';

const dom = installTestDom();
const { cleanup, fireEvent, render } = await import('@testing-library/react');
afterEach(cleanup);
after(() => dom.window.close());

const now = Date.parse('2026-12-21T18:00:00Z');
const noCredential = () => Promise.reject(new Error('not requested'));

function meeting(
  more: Partial<EventVideoStatus>,
  recording: EventVideoRecording,
) {
  return render(
    <EventVideoPanel
      video={{
        meetingKind: 'native',
        canJoin: true,
        canManage: true,
        nativeAvailable: true,
        startsAt: '2026-12-21T17:50:00Z',
        endsAt: '2026-12-21T19:00:00Z',
        admissionRequired: false,
        admission: 'none',
        participation: 'presenter',
        ...more,
      }}
      pending={false}
      controls={false}
      requestCredential={noCredential}
      recording={recording}
      now={now}
    />,
  );
}

function control(recording: boolean, canRecord: boolean) {
  const calls: string[] = [];
  const view = meeting(
    {},
    {
      recording,
      ...(canRecord
        ? {
            control: {
              recording,
              onStart: () => calls.push('start'),
              onStop: () => calls.push('stop'),
            },
          }
        : {}),
    },
  );
  return { calls, view };
}

void test('organizers record and stop; others get no control', () => {
  const idle = control(false, true);
  fireEvent.click(idle.view.getByRole('button', { name: 'Record' }));
  assert.deepEqual(idle.calls, ['start']);
  cleanup();
  const live = control(true, true);
  fireEvent.click(live.view.getByRole('button', { name: 'Stop recording' }));
  assert.deepEqual(live.calls, ['stop']);
  cleanup();
  const attendee = control(true, false);
  assert.equal(attendee.view.queryByRole('button', { name: /record/i }), null);
});

void test('everyone who may join is told the meeting is being recorded', () => {
  const inside = meeting({ canManage: false }, { recording: true });
  assert.ok(inside.getByText(/This meeting is being recorded/));
  assert.ok(inside.getByText(/you agree to be recorded/));
  cleanup();
  const waiting = meeting(
    {
      canJoin: false,
      canManage: false,
      admissionRequired: true,
      admission: 'waiting',
    },
    { recording: true },
  );
  assert.ok(waiting.getByText(/You are in the waiting room/));
  assert.ok(waiting.getByText(/This meeting is being recorded/));
});

void test('organizers download only finished recordings', () => {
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
  assert.ok(view.getByText(/19 minutes · Kept until/));
  assert.ok(view.getByText('Ready'));
  assert.ok(view.getByText(/Storage refused the upload\./));
  const buttons = view.getAllByRole('button', { name: 'Download' });
  assert.equal(buttons.length, 1);
  fireEvent.click(buttons[0]!);
  assert.deepEqual(downloads, ['f3200000-0000-4000-8000-000000000145']);
});

void test('an unrecorded meeting says so', () => {
  const view = render(
    <EventRecordingList
      recordings={[]}
      pending={false}
      onDownload={() => {}}
    />,
  );
  assert.ok(view.getByText('This meeting has not been recorded.'));
});
