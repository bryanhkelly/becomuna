import assert from 'node:assert/strict';
import test from 'node:test';
import { formatDate, formatDateTime, formatMonth } from '../src/lib/format.js';

void test('civil attendance dates are not shifted by the viewer timezone', () => {
  assert.equal(
    formatDate('2026-12-05', {
      locale: 'en-US',
      timeZone: 'America/Los_Angeles',
    }),
    'Dec 5, 2026',
  );
  assert.equal(
    formatDate('2026-12-05', { locale: 'en-US', timeZone: 'Pacific/Auckland' }),
    'Dec 5, 2026',
  );
});

void test('instants follow the explicit site timezone', () => {
  const value = '2026-12-06T01:00:00Z';
  assert.match(
    formatDateTime(value, { locale: 'en-US', timeZone: 'America/Los_Angeles' }),
    /Dec 5, 2026/,
  );
  assert.match(
    formatDateTime(value, { locale: 'en-US', timeZone: 'Pacific/Auckland' }),
    /Dec 6, 2026/,
  );
});

void test('missing and invalid dates are explicit; invalid site zone falls back to ISO', () => {
  assert.equal(formatDate(null), 'Not scheduled');
  assert.equal(formatDateTime('not-a-date'), 'Not scheduled');
  assert.equal(
    formatDateTime('2026-12-06T01:00:00Z', { timeZone: 'invalid' }),
    '2026-12-06T01:00:00.000Z',
  );
  assert.equal(formatMonth(new Date(2026, 11, 1), 'en-US'), 'December 2026');
});

void test('invalid calendar dates and date-only values cannot silently shift days', () => {
  assert.equal(formatDate('2026-02-31'), 'Not scheduled');
  assert.equal(
    formatDateTime('2026-12-05', {
      locale: 'en-US',
      timeZone: 'America/Los_Angeles',
    }),
    'Dec 5, 2026',
  );
});
