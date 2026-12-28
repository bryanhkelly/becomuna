import assert from 'node:assert/strict';
import test from 'node:test';
import { ledgerReport, targetIdentity } from './check-ledger.mjs';

const migrations = ['0001-a', '0002-b', '0003-c'].map((version) => ({
  version,
  schemaSha256: `sha-${version}`,
}));
const row = (version, sha256 = `sha-${version}`) => ({ version, sha256 });

test('migrations after the last applied one are waiting, not wrong', () => {
  assert.deepEqual(ledgerReport(migrations, [row('0001-a'), row('0002-b')]), {
    applied: 2,
    awaiting: ['0003-c'],
    problems: [],
  });
});

test('skipped, altered and unknown migrations are problems', () => {
  assert.deepEqual(
    ledgerReport(migrations, [
      row('0001-a', 'other'),
      row('0003-c'),
      row('0004-d'),
    ]).problems,
    [
      '0001-a: applied from a different file',
      '0002-b: skipped',
      '0004-d: not in this manifest',
    ],
  );
});

test('the target is shown without its login', () => {
  assert.equal(
    targetIdentity('postgresql://owner:secret@db.example.test/main?a=b'),
    'db.example.test/main',
  );
});
