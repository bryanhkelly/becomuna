import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectEvidence,
  invoiceBalances,
  summarizeEvidencePage,
} from '../src/lib/intelligence-evidence.js';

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

void test('bounded reads traverse cursors and distinguish truncation', async () => {
  const signal = new AbortController().signal;
  const load = (_signal: AbortSignal, cursor: string | undefined) =>
    Promise.resolve(
      cursor
        ? { items: [{ id: 'b' }], nextCursor: null }
        : { items: [{ id: 'a' }], nextCursor: 'next' },
    );
  assert.deepEqual(await collectEvidence(load, signal), {
    items: [{ id: 'a' }, { id: 'b' }],
    pages: 2,
    complete: true,
  });
  assert.deepEqual(await collectEvidence(load, signal, 1), {
    items: [{ id: 'a' }],
    pages: 1,
    complete: false,
  });
});

void test('bounded reads reject duplicates, cursor loops and aborts', async () => {
  const controller = new AbortController();
  await assert.rejects(
    collectEvidence(
      () => Promise.resolve({ items: [{ id: 'a' }], nextCursor: 'next' }),
      controller.signal,
    ),
    /Records changed/,
  );
  await assert.rejects(
    collectEvidence(
      () => Promise.resolve({ items: [], nextCursor: 'next' }),
      controller.signal,
    ),
    /repeated a cursor/,
  );
  controller.abort();
  await assert.rejects(
    collectEvidence(
      () => Promise.resolve({ items: [], nextCursor: null }),
      controller.signal,
    ),
  );
});

void test('invoice balances preserve exact decimals and currencies', () => {
  const result = invoiceBalances([
    {
      currency: 'USD',
      total: '999999999999999999.123456',
      allocated: '0.123456',
      outstanding: '999999999999999999',
    },
    {
      currency: 'USD',
      total: '0.876544',
      allocated: '0.876544',
      outstanding: '0',
    },
    { currency: 'EUR', total: '25', allocated: '5', outstanding: '20' },
  ]);
  assert.deepEqual(result, [
    {
      currency: 'EUR',
      count: 1,
      total: '25.000000',
      allocated: '5.000000',
      outstanding: '20.000000',
    },
    {
      currency: 'USD',
      count: 2,
      total: '1000000000000000000.000000',
      allocated: '1.000000',
      outstanding: '999999999999999999.000000',
    },
  ]);
  assert.deepEqual(invoiceBalances([]), []);
  assert.throws(() =>
    invoiceBalances([
      { currency: 'USD', total: 'NaN', allocated: '0', outstanding: '0' },
    ]),
  );
});
