import assert from 'node:assert/strict';
import test from 'node:test';
import { toCsv } from '../src/lib/person-record.js';
import {
  loadedScoresText,
  MOST_SCORES,
  parseCsv,
  readScoreSheet,
  scoreSheet,
} from '../src/lib/score-sheet.js';
import {
  scoreKey,
  type ScoreItem,
  type ScoreRow,
} from '../src/lib/score-grid.js';

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const item = (n: number, more: Partial<ScoreItem> = {}): ScoreItem => ({
  id: uuid(n),
  title: `Work ${n}`,
  maxPoints: '50.000000',
  countsAt: null,
  source: 'manual',
  gradeCategory: null,
  extraCredit: false,
  ...more,
});
const row = (
  learner: number,
  work: number,
  more: Partial<ScoreRow> = {},
): ScoreRow => ({
  itemId: uuid(work),
  classEnrollmentId: uuid(learner),
  givenName: 'Ada',
  familyName: 'Learner',
  submitted: false,
  expectedHead: 1,
  disposition: 'scored',
  points: '40.500000',
  releasedAt: null,
  ...more,
});
const paper = item(1, { title: '=Paper, "one"' });
const quiz = item(2, { source: 'assessment' });
const blank = { disposition: null, points: null } as const;
const rows = [
  row(10, 1),
  row(10, 2),
  row(11, 1, { givenName: 'Théo', familyName: 'Abel', ...blank }),
];
const read = (table: string[][]) => {
  const result = readScoreSheet(toCsv(table), [paper, quiz], rows);
  assert.ok(typeof result !== 'string');
  return result;
};

void test('a downloaded file comes back without changes', () => {
  const sheet = scoreSheet([paper, quiz], rows, [
    { classEnrollmentId: uuid(10), percentage: '81.00', label: 'Pass' },
  ]);
  assert.deepEqual(sheet[1], [
    'Abel',
    'Théo',
    uuid(11),
    '',
    '',
    'Not assigned',
  ]);
  assert.deepEqual(sheet[2]?.slice(3), ['Pass (81%)', '40.5', '40.5']);
  const loaded = read(sheet);
  assert.deepEqual([loaded.drafts, loaded.locked], [{}, 0]);
  assert.match(loadedScoresText(loaded), /Nothing in this file differs/);
  // As Excel writes it where a comma is the decimal mark.
  const text = `\uFEFF${sheet.map((line) => line.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(';')).join('\n')}`;
  const again = readScoreSheet(text, [paper, quiz], rows);
  assert.ok(typeof again !== 'string');
  assert.deepEqual(again.drafts, {});
});

void test('only changed scores are loaded, and wrong ones stay visible', () => {
  const heading = ['Learner ID', `x [${uuid(1)}]`, `y [${uuid(2)}]`];
  const loaded = read([
    heading,
    [uuid(10), '41.50', '12'],
    [uuid(11), 'ten', ''],
    [uuid(99), '5', ''],
  ]);
  assert.deepEqual(loaded.drafts, {
    [scoreKey(uuid(10), uuid(1))]: '41.5',
    [scoreKey(uuid(11), uuid(1))]: 'ten',
  });
  assert.deepEqual(
    [loaded.itemIds, loaded.locked, loaded.unknownLearners],
    [[uuid(1)], 1, 1],
  );
  assert.deepEqual(read([heading, [uuid(10), '40.50', '']]).drafts, {});
  assert.deepEqual(read([heading, [uuid(10), '', '']]).drafts, {});
  assert.equal(
    read([[...heading, `z [${uuid(77)}]`], [uuid(10)]]).unknownWork,
    1,
  );
});

void test('a file that cannot be matched is refused', () => {
  for (const [table, reason] of [
    [[['Name'], ['Ada']], /no Learner ID/],
    [
      [
        ['Learner ID', 'Paper'],
        [uuid(10), '4'],
      ],
      /No column names/,
    ],
    [[['Learner ID', `a [${uuid(1)}]`, `b [${uuid(1)}]`]], /two columns/],
    [[['Learner ID', `a [${uuid(1)}]`], [uuid(10)], [uuid(10)]], /two rows/],
    [[], /no Learner ID/],
  ] as [string[][], RegExp][]) {
    const result = readScoreSheet(toCsv(table), [paper], rows);
    assert.ok(typeof result === 'string');
    assert.match(result, reason);
  }
});

void test('one save is filled and the rest are counted', () => {
  const class_ = Array.from({ length: MOST_SCORES + 5 }, (_, n) =>
    row(1000 + n, 1, blank),
  );
  const loaded = readScoreSheet(
    toCsv([
      ['Learner ID', `a [${uuid(1)}]`],
      ...class_.map((entry) => [entry.classEnrollmentId, '7']),
    ]),
    [paper],
    class_,
  );
  assert.ok(typeof loaded !== 'string');
  assert.equal(Object.keys(loaded.drafts).length, MOST_SCORES);
  assert.equal(loaded.remaining, 5);
  assert.match(loadedScoresText(loaded), /again for the other 5/);
});

void test('quoted cells keep separators, quotes and line breaks', () => {
  assert.deepEqual(parseCsv('a,"b, ""c""\nd"\r\n\r\n,e'), [
    ['a', 'b, "c"\nd'],
    ['', 'e'],
  ]);
});
