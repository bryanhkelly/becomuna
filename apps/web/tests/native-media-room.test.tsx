import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import { NativeMediaRoom } from '../src/components/native-media-room.js';
import {
  mediaControlsFor,
  validateNativeMediaCredential,
} from '../src/lib/use-native-media-room.js';

const dom = installTestDom();
const { cleanup, fireEvent, render, waitFor } =
  await import('@testing-library/react');
afterEach(cleanup);
after(() => dom.window.close());

void test('native media room requests access only after an explicit join', async () => {
  const requests: string[] = [];
  const room = render(
    <NativeMediaRoom
      requestCredential={(key) => {
        requests.push(key);
        return Promise.reject(new Error('unavailable'));
      }}
    />,
  );
  assert.equal(requests.length, 0);
  assert.equal(room.queryByRole('button', { name: 'Unmute microphone' }), null);
  fireEvent.click(room.getByRole('button', { name: 'Join meeting' }));
  await waitFor(() => assert.equal(requests.length, 1));
  await waitFor(() => assert.ok(room.getByText(/could not be confirmed/)));
  fireEvent.click(room.getByRole('button', { name: 'Join meeting' }));
  await waitFor(() => assert.equal(requests.length, 2));
  assert.equal(requests[0], requests[1]);
});

void test('native media join aborts when the scoped experience unmounts', async () => {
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
  await waitFor(() => assert.ok(signal));
  room.unmount();
  assert.equal(signal?.aborted, true);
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
