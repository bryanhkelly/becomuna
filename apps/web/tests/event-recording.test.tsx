import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import {
  EventRecordingControl,
  EventRecordingList,
  EventRecordingNotice,
  type EventRecording,
} from '../src/components/event-recording.js';

const dom = installTestDom();
const { cleanup, fireEvent, render } = await import('@testing-library/react');
afterEach(cleanup);
after(() => dom.window.close());

function control(recording: boolean, canRecord: boolean) {
  const calls: string[] = [];
  const view = render(
    <EventRecordingControl
      recording={recording}
      canRecord={canRecord}
      pending={false}
      onStart={() => calls.push('start')}
      onStop={() => calls.push('stop')}
    />,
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
  assert.equal(attendee.view.queryByRole('button'), null);
});

void test('everyone is told the meeting is being recorded', () => {
  const view = render(<EventRecordingNotice />);
  assert.ok(view.getByText(/This meeting is being recorded/));
  assert.ok(view.getByText(/you agree to be recorded/));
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
