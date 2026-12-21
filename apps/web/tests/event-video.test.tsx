import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { installTestDom } from './dom.js';
import {
  EventVideoPanel,
  type EventVideoStatus,
} from '../src/components/event-video-panel.js';

const dom = installTestDom();
const { cleanup, fireEvent, render } = await import('@testing-library/react');
afterEach(cleanup);
after(() => dom.window.close());

const now = Date.parse('2026-12-21T18:00:00Z');
const later = '2026-12-21T19:00:00Z';
const noCredential = () => Promise.reject(new Error('not requested'));

function panel(video: EventVideoStatus, onAdd = () => {}, onRemove = () => {}) {
  return render(
    <EventVideoPanel
      video={video}
      pending={false}
      onAdd={onAdd}
      onRemove={onRemove}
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
