import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import {
  meetingElapsed,
  NativeMediaRoom,
} from '../src/components/native-media-room.js';
import {
  mediaControlsFor,
  validateNativeMediaCredential,
} from '../src/lib/use-native-media-room.js';

const dom = installTestDom();
const { cleanup, fireEvent, render, waitFor, within } =
  await import('@testing-library/react');
afterEach(cleanup);
after(() => dom.window.close());

const body = () => within(document.body);

void test('opening a meeting shows the step before joining; access is requested on Join now', async () => {
  const requests: string[] = [];
  const room = render(
    <NativeMediaRoom
      meeting={{
        title: 'Planning meeting',
        when: 'Today, 6:00 PM to 7:00 PM',
        name: 'Ada Example',
      }}
      requestCredential={(key) => {
        requests.push(key);
        return Promise.reject(new Error('unavailable'));
      }}
    />,
  );
  fireEvent.click(room.getByRole('button', { name: 'Join meeting' }));
  const preview = within(
    await body().findByRole('dialog', { name: 'Planning meeting' }),
  );
  assert.ok(preview.getByText('Today, 6:00 PM to 7:00 PM'));
  assert.equal(requests.length, 0);
  // This browser has no camera or microphone: the person may still join.
  await waitFor(() => assert.ok(preview.getByText(/join without them/)));
  fireEvent.click(preview.getByRole('button', { name: 'Join now' }));
  await waitFor(() => assert.equal(requests.length, 1));
  await waitFor(() => assert.ok(preview.getByText(/could not join/)));
  fireEvent.click(preview.getByRole('button', { name: 'Join now' }));
  await waitFor(() => assert.equal(requests.length, 2));
  assert.equal(requests[0], requests[1]);
  await waitFor(() => assert.ok(preview.getByText(/could not join/)));
  fireEvent.click(preview.getByRole('button', { name: 'Close' }));
  assert.equal(body().queryByRole('dialog'), null);
});

void test('joining aborts when the page goes away', async () => {
  let signal: AbortSignal | undefined;
  const room = render(
    <NativeMediaRoom
      requestCredential={(_key, requestSignal) => {
        signal = requestSignal;
        return new Promise(() => undefined);
      }}
    />,
  );
  fireEvent.click(room.getByRole('button', { name: 'Join meeting' }));
  fireEvent.click(await body().findByRole('button', { name: 'Join now' }));
  await waitFor(() => assert.ok(signal));
  room.unmount();
  assert.equal(signal?.aborted, true);
});

void test('time in the meeting reads as a clock', () => {
  assert.equal(meetingElapsed(0), '0:00');
  assert.equal(meetingElapsed(724_900), '12:04');
  assert.equal(meetingElapsed(3_729_000), '1:02:09');
});

void test('media controls and secure credential checks preserve authorized role', () => {
  assert.deepEqual(mediaControlsFor('viewer'), {
    camera: false,
    microphone: false,
    screen: false,
  });
  assert.deepEqual(mediaControlsFor('participant'), {
    camera: true,
    microphone: true,
    screen: false,
  });
  assert.deepEqual(mediaControlsFor('presenter'), {
    camera: true,
    microphone: true,
    screen: true,
  });
  const now = Date.now();
  const credential = {
    connectionId: '00000000-0000-4000-8000-000000000001',
    participation: 'viewer' as const,
    serverUrl: 'wss://fixture.livekit.cloud',
    participantToken: 'ephemeral-token',
    expiresAt: new Date(now + 1000).toISOString(),
  };
  assert.doesNotThrow(() => validateNativeMediaCredential(credential, now));
  for (const serverUrl of [
    'ws://fixture.livekit.cloud',
    'wss://example.com/path',
    'wss://user:pass@fixture.livekit.cloud',
  ]) {
    assert.throws(() =>
      validateNativeMediaCredential({ ...credential, serverUrl }, now),
    );
  }
  assert.throws(() => validateNativeMediaCredential(credential, now + 1000));
});
