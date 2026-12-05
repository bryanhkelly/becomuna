import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeEvidencePage } from '../src/lib/intelligence-evidence.js';

const records = [
  { id: 'a', state: 'active' },
  { id: 'b', state: 'draft' },
  { id: 'c', state: 'active' },
  { id: 'd', state: '' },
];

void test('operational breakdown counts only supplied records', () => {
  const summary = summarizeEvidencePage(records, null);
  assert.equal(summary.points.length, 3);
  assert.equal(
    summary.points.reduce((total, point) => total + point.value, 0),
    records.length,
  );
  assert.equal(
    summary.points.find((point) => point.id === 'active')?.value,
    2,
  );
  assert.deepEqual(summary.rows, records);
});

void test('chart focus filters exact rows without changing the page series', () => {
  const summary = summarizeEvidencePage(records, 'active');
  assert.equal(summary.selectedState, 'active');
  assert.deepEqual(
    summary.rows.map((row) => row.id),
    ['a', 'c'],
  );
  assert.deepEqual(
    summary.points,
    summarizeEvidencePage(records, null).points,
  );
});

void test('stale focus and empty responses do not invent records', () => {
  assert.equal(
    summarizeEvidencePage(records, 'absent').selectedState,
    null,
  );
  assert.deepEqual(summarizeEvidencePage([], 'active'), {
    points: [],
    selectedState: null,
    rows: [],
  });
  assert.deepEqual(
    summarizeEvidencePage(records, 'Unknown').rows.map((row) => row.id),
    ['d'],
  );
});
