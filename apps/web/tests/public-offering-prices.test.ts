import assert from 'node:assert/strict';
import test from 'node:test';
import {
  publicOfferingEntry,
  publicOfferingPriceSummary,
} from '../src/lib/public-website.js';

const price = (amount: string, currency = 'USD') => ({ amount, currency });

void test('public program prices use exact minima independently of response order', () => {
  const prices = [price('120'), price('9.25'), price('9.250001')];
  assert.equal(publicOfferingPriceSummary(prices), 'From USD 9.25');
  assert.equal(
    publicOfferingPriceSummary([...prices].reverse()),
    'From USD 9.25',
  );
});

void test('public prices never round authoritative six-place decimals', () => {
  assert.equal(
    publicOfferingPriceSummary([
      price('999999999999999999.000002'),
      price('999999999999999999.000001'),
    ]),
    'From USD 999,999,999,999,999,999.000001',
  );
});

void test('equal prices display once and free options do not imply every option is free', () => {
  assert.equal(
    publicOfferingPriceSummary([price('09'), price('9.0000')]),
    'USD 9.00',
  );
  assert.equal(
    publicOfferingPriceSummary([price('20'), price('0.0')]),
    'Free option available',
  );
  assert.equal(publicOfferingPriceSummary([price('0.0'), price('0')]), 'Free');
  assert.equal(publicOfferingPriceSummary([]), undefined);
});

void test('different currencies do not have a comparable minimum', () => {
  const prices = [price('20', 'USD'), price('5', 'EUR')];
  assert.equal(
    publicOfferingPriceSummary(prices),
    'See pricing options by currency',
  );
  assert.equal(
    publicOfferingPriceSummary([...prices].reverse()),
    'See pricing options by currency',
  );
});

void test('invalid prices do not create misleading discounts', () => {
  assert.equal(
    publicOfferingPriceSummary([price('10'), price('-2')]),
    'See pricing options',
  );
  assert.equal(
    publicOfferingPriceSummary([price('5', 'usd')]),
    'See pricing options',
  );
});

void test('a listed program says how long the way in is open, or that it is not', () => {
  const entry = (
    step: string,
    policy: string | null = 'open',
    opensAt: string | null = null,
  ) =>
    publicOfferingEntry(
      {
        registrationClosesAt: '2027-02-01T12:00:00Z',
        entry: { policy, step, opensAt },
      },
      'UTC',
    );
  assert.deepEqual(entry('register'), {
    open: true,
    text: 'Registration closes Feb 1, 2027',
  });
  assert.equal(entry('apply', null).text, 'Applications close Feb 1, 2027');
  assert.equal(
    entry('ask_for_place', 'approval').text,
    'Requests close Feb 1, 2027',
  );
  assert.deepEqual(entry('closed', 'admission'), {
    open: false,
    text: 'Applications closed',
  });
  assert.deepEqual(entry('wait_until_open', 'open', '2027-03-01T12:00:00Z'), {
    open: false,
    text: 'Registration opens Mar 1, 2027',
  });
  assert.deepEqual(entry('wait_for_class'), {
    open: false,
    text: 'Not open yet',
  });
});
