import assert from 'node:assert/strict';
import test from 'node:test';
import { officialRecordPrograms } from '../src/lib/official-record-programs.js';

void test('only schools, and programs already keeping records, are offered official records', () => {
  const program = (operationId: string, enabled = false, inUse = false) => ({
    operationId,
    enabled,
    inUse,
  });
  assert.deepEqual(
    officialRecordPrograms(
      [
        program('school'),
        program('community'),
        program('community-on', true),
        program('community-used', false, true),
        program('unlisted'),
      ],
      [
        { id: 'school', kind: 'school' },
        { id: 'community', kind: 'community_learning' },
        { id: 'community-on', kind: 'community_learning' },
        { id: 'community-used', kind: 'other' },
      ],
    ).map((item) => item.operationId),
    ['school', 'community-on', 'community-used'],
  );
});
