import assert from 'node:assert/strict';
import test from 'node:test';
import { timeZoneOptions } from '../src/lib/time-zone-options.js';

void test('a school can keep a zone outside the United States', () => {
  const usual = timeZoneOptions('America/Denver', null);
  assert.equal(
    usual.filter((item) => item.value === 'America/Denver').length,
    1,
  );
  assert.deepEqual(
    timeZoneOptions('Europe/London', 'Europe/London').slice(usual.length),
    [{ value: 'Europe/London', label: 'London time' }],
  );
  // Each one is a zone that browsers and servers know.
  for (const { value } of usual)
    assert.ok(new Intl.DateTimeFormat('en-US', { timeZone: value }));
});
