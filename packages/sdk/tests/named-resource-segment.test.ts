import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addressSlug,
  compactResourceId,
  namedResourceSegment,
  parseResourceSegment,
} from '../src/index.js';

const id = 'd8082b23-b28c-454d-a144-6860ef19d9ea';
const other = 'f1000000-0000-4000-8000-000000000003';

void test('names become short readable slugs', () => {
  assert.equal(addressSlug('Algebra 1 — Período 2'), 'algebra-1-periodo-2');
  assert.equal(
    addressSlug("Women's Health & Wellness"),
    'womens-health-wellness',
  );
  assert.equal(addressSlug('数学'), '');
  const long = addressSlug('introduction '.repeat(12));
  assert.ok(long.length <= 60 && long.endsWith('introduction'));
  assert.equal(addressSlug('x'.repeat(90)).length, 60);
});

void test('only the id at the end identifies a record', () => {
  for (const uuid of [id, other]) {
    const short = compactResourceId(uuid);
    for (const [segment, slug] of [
      [uuid, ''],
      [short, ''],
      [namedResourceSegment(uuid, 'Algebra 1'), 'algebra-1'],
      [`renamed-since-${short}`, 'renamed-since'],
    ] as const)
      assert.deepEqual(parseResourceSegment(segment), { id: uuid, slug });
  }
  assert.notEqual(
    namedResourceSegment(id, 'Algebra 1'),
    namedResourceSegment(other, 'Algebra 1'),
  );
});

void test('ids that contain or start with a hyphen still parse', () => {
  for (const uuid of [
    'fbefbefb-efbe-4fbe-bbef-befbefbefbef',
    'ffffffff-ffff-4fff-bfff-ffffffffffff',
  ])
    assert.deepEqual(parseResourceSegment(namedResourceSegment(uuid, 'Art')), {
      id: uuid,
      slug: 'art',
    });
});

void test('other text is not a record', () => {
  for (const text of [
    'new',
    'algebra-1',
    '',
    `Bad Name-${compactResourceId(id)}`,
    'a'.repeat(22),
  ])
    assert.equal(parseResourceSegment(text), null, text);
});
