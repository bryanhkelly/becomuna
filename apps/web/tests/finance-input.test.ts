import assert from 'node:assert/strict';
import test from 'node:test';
import { currencyCode, positiveDecimal } from '../src/lib/finance-input.js';

void test('finance decimal validation preserves exact amounts', () => {
  assert.equal(
    positiveDecimal(' 999999999999999999.123456 '),
    '999999999999999999.123456',
  );
  assert.equal(positiveDecimal('0.000001'), '0.000001');
  for (const input of [
    '0',
    '0.000000',
    '-1',
    '1e3',
    '1,000',
    '1.0000001',
    '1000000000000000000',
  ]) {
    assert.throws(() => positiveDecimal(input), input);
  }
});

void test('currency code normalization validates shape', () => {
  assert.equal(currencyCode(' usd '), 'USD');
  assert.throws(() => currencyCode('US'));
  assert.throws(() => currencyCode('123'));
});
