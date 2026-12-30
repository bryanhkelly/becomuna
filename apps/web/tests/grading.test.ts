import assert from 'node:assert/strict';
import test from 'node:test';
import {
  currentGradeLabel,
  missingCountsText,
  gradeBandsText,
  gradeNumber,
  gradingSettingsFields,
  gradingSettingsFrom,
  missingWorkFields,
  parseGradeBands,
  recordingDays,
} from '../src/lib/grading.js';

void test('a family reads how missing work counts', () => {
  assert.equal(missingCountsText('zero', null), 'Counts as zero');
  assert.equal(missingCountsText('percent', '50.00'), 'Counts as 50%');
  assert.equal(missingCountsText('exclude', null), 'Left out of the grade');
  assert.equal(missingCountsText('block', null), 'Not in the grade yet');
});

void test('grade thresholds round-trip and refuse an incomplete scale', () => {
  const bands = parseGradeBands('Pass: 70\n\nNot yet: 0');
  assert.deepEqual(bands, [
    { label: 'Pass', minPercent: 70 },
    { label: 'Not yet', minPercent: 0 },
  ]);
  assert.deepEqual(parseGradeBands(gradeBandsText(bands)), bands);
  for (const refused of ['Pass: 70', 'Pass 70\nNo: 0', 'A: 0\nA: 50', 'A: 101'])
    assert.throws(() => parseGradeBands(refused));
});

void test('a percentage is sent only when missing work uses one', () => {
  const values = {
    missingPercent: '50',
    missingGraceDays: '3',
    ungraded: 'block',
    undated: 'exclude',
  };
  assert.deepEqual(gradingSettingsFrom({ ...values, missing: 'percent' }), {
    missing: 'percent',
    missingPercent: 50,
    missingGraceDays: 3,
    ungraded: 'block',
    undated: 'exclude',
  });
  assert.equal(
    'missingPercent' in gradingSettingsFrom({ ...values, missing: 'zero' }),
    false,
  );
  assert.throws(() => gradingSettingsFrom({ ...values, missing: 'other' }));
  const percent = gradingSettingsFields({
    method: 'total_points',
    categories: [],
    missing: 'block',
    missingPercent: null,
    missingGraceDays: 0,
    ungraded: 'block',
    undated: 'block',
  }).find((field) => field.name === 'missingPercent');
  assert.equal(percent?.validate?.('', { missing: 'zero' }), undefined);
  assert.ok(percent?.validate?.('', { missing: 'percent' }));
  assert.ok(percent?.validate?.('100', { missing: 'percent' }));
  assert.equal(percent?.validate?.('50', { missing: 'percent' }), undefined);
});

void test('a current grade reads plainly', () => {
  assert.equal(gradeNumber('40.000000'), '40');
  assert.equal(gradeNumber('100'), '100');
  assert.equal(
    currentGradeLabel({ percentage: null, label: null }),
    'No graded work yet',
  );
  assert.equal(currentGradeLabel({ percentage: '80.00', label: null }), '80%');
  assert.equal(
    currentGradeLabel({ percentage: '86.67', label: 'Pass' }),
    'Pass (86.67%)',
  );
});

void test('one number of days serves counting and automatic recording', () => {
  const settings = {
    method: 'total_points' as const,
    categories: [],
    missing: 'zero' as const,
    missingPercent: null,
    missingGraceDays: 2,
    ungraded: 'block' as const,
    undated: 'block' as const,
  };
  assert.deepEqual(
    missingWorkFields(settings).map((field) => field.name),
    ['missing', 'missingPercent', 'missingGraceDays'],
  );
  // A class that cannot choose how it counts still says when it is recorded.
  const [days] = missingWorkFields(settings, false);
  assert.equal(days?.name, 'missingGraceDays');
  assert.equal(days?.initialValue, 2);
  assert.equal(days?.validate?.('14', { record: true }), undefined);
  assert.match(days?.validate?.('15', { record: true }) ?? '', /14 days/);
  assert.equal(days?.validate?.('15', { record: false }), undefined);
  // A wait that is not whole days never becomes shorter.
  assert.deepEqual([0, 1, 24, 25, 336].map(recordingDays), [0, 1, 1, 2, 14]);
});
