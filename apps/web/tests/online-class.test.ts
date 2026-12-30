import assert from 'node:assert/strict';
import test from 'node:test';
import { onlineClassSession } from '../src/lib/online-class.js';
import { offersOnlineJoin } from '../src/lib/online-join.js';

const at = Date.parse('2026-12-30T12:30:00.000Z');
const session = (id: string, from: string, to: string, more = {}) => ({
  id,
  deliveryMode: 'online_live',
  state: 'scheduled',
  startsAt: `2026-12-30T${from}:00.000Z`,
  endsAt: `2026-12-30T${to}:00.000Z`,
  ...more,
});

void test('the session under way comes before the next one', () => {
  const earlier = session('earlier', '10:00', '11:00');
  const current = session('current', '12:00', '13:00', {
    deliveryMode: 'blended',
  });
  const later = session('later', '15:00', '16:00');
  const latest = session('latest', '18:00', '19:00');
  assert.equal(
    onlineClassSession([latest, later, current, earlier], at)?.session.id,
    'current',
  );
  const next = onlineClassSession([latest, later, earlier], at);
  assert.deepEqual([next?.session.id, next?.status], ['later', 'upcoming']);
});

void test('sessions that are not online, cancelled or over are not offered', () => {
  assert.equal(
    onlineClassSession(
      [
        session('a', '12:00', '13:00', { deliveryMode: 'onsite' }),
        session('b', '12:00', '13:00', { deliveryMode: 'facilitated' }),
        session('c', '12:00', '13:00', { state: 'cancelled' }),
        session('d', '12:00', '13:00', { state: 'completed' }),
        session('e', '10:00', '11:00'),
      ],
      at,
    ),
    undefined,
  );
});

void test('joining without a code needs a running online or blended session', () => {
  const running = (deliveryMode: string) => ({
    deliveryMode,
    state: 'in_progress',
  });
  assert.equal(offersOnlineJoin(running('online_live'), true), true);
  assert.equal(offersOnlineJoin(running('blended'), false), true);
  // Someone in the room of a blended class pairs with the code instead.
  assert.equal(offersOnlineJoin(running('blended'), true), false);
  assert.equal(offersOnlineJoin(running('facilitated'), false), false);
  assert.equal(
    offersOnlineJoin(
      { deliveryMode: 'online_live', state: 'scheduled' },
      false,
    ),
    false,
  );
  assert.equal(offersOnlineJoin(undefined, false), false);
});
