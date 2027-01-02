import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  classroomMediaInFocus,
  type Playback,
  projectedPosition,
} from '../src/lib/classroom-playback.js';
import type { ClassroomState } from '../src/lib/classroom-state.js';

const playback: Playback = {
  assetId: 'asset',
  title: 'Instruction',
  positionSeconds: 30,
  sequence: 3,
  occurredAt: '2026-12-05T11:00:00Z',
  serverTime: '2026-12-05T11:00:05Z',
  playing: true,
};

void test('playing state advances from server time and paused state does not', () => {
  assert.equal(projectedPosition(playback), 35);
  assert.equal(projectedPosition(playback, 2000), 37);
  assert.equal(projectedPosition({ ...playback, playing: false }, 2000), 30);
  assert.equal(
    projectedPosition({ ...playback, serverTime: '2026-12-05T10:59:59Z' }),
    30,
  );
});

void test('a newer activity takes presentation focus until new media control', () => {
  const activity: ClassroomState['activities'][number] = {
    id: 'activity',
    title: 'Reflection',
    body: 'Answer the question.',
    releasedAt: '2026-12-05T11:00:01Z',
    closedAt: null,
    resultsShown: false,
    responseId: null,
    responseCount: null,
    options: [],
    pollResults: [],
  };
  assert.equal(classroomMediaInFocus(playback, activity), false);
  assert.equal(classroomMediaInFocus(playback, undefined), true);
  assert.equal(
    classroomMediaInFocus(playback, {
      ...activity,
      releasedAt: '2026-12-05T10:59:59Z',
    }),
    true,
  );
});
