import assert from 'node:assert/strict';
import test from 'node:test';
import { fundingLeft } from '../src/lib/funding.js';

void test('funding says what is left in its own unit', () => {
  const left = (
    unit: 'money' | 'session' | 'class' | 'credit',
    quantity: string,
    remaining: string,
  ) =>
    fundingLeft({
      unit,
      currency: unit === 'money' ? 'USD' : null,
      quantity,
      remaining,
    });
  assert.equal(
    left('money', '200.000000', '150.500000'),
    'USD 150.50 of USD 200.00 left',
  );
  assert.equal(
    left('session', '10.000000', '8.000000'),
    '8 of 10 sessions left',
  );
  assert.equal(left('credit', '3.000000', '1.500000'), '1.5 of 3 credits left');
  assert.equal(left('class', '2.000000', '0.000000'), 'All used');
});
