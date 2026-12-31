import assert from 'node:assert/strict';
import test from 'node:test';
import {
  offeringDates,
  openDateFields,
  openDatesText,
  opensLater,
  readOpenDates,
} from '../src/lib/registration-dates.js';

const timeZone = 'America/Los_Angeles';
const now = Date.parse('2027-01-05T12:00:00Z');
const closesAt = '2027-01-11T07:59:00.000Z';

void test('dates are typed and shown on the clock of the institution', () => {
  assert.deepEqual(
    readOpenDates({ opensAt: '', closesAt: '2027-01-10T23:59' }, timeZone),
    { opensAt: null, closesAt },
  );
  const [opens, closes] = openDateFields({ opensAt: null, closesAt, timeZone });
  assert.equal(opens?.initialValue, '');
  assert.equal(closes?.initialValue, '2027-01-10T23:59');
  assert.match(closes?.description ?? '', /Los Angeles time/);
  assert.match(
    openDatesText('Applications', { opensAt: null, closesAt, timeZone }, now) ??
      '',
    /^Applications close on Jan 10, 2027/,
  );
});

void test('a closing time before the opening time is explained', () => {
  const values = { opensAt: '2027-01-10T09:00', closesAt: '2027-01-10T09:00' };
  const read = readOpenDates(values, timeZone);
  assert.ok('error' in read);
  const field = openDateFields({ opensAt: null, closesAt: null, timeZone })[1];
  assert.equal(field?.validate?.('', values), read.error);
  assert.deepEqual(readOpenDates({}, timeZone), {
    opensAt: null,
    closesAt: null,
  });
});

void test('people read whether it opens, closes or has closed', () => {
  const say = (dates: { opensAt?: string; closesAt?: string }) =>
    openDatesText(
      'Registration',
      { opensAt: null, closesAt: null, ...dates, timeZone },
      now,
    ) ?? '';
  assert.match(say({ opensAt: '2027-01-06T17:00:00Z' }), /^Registration opens/);
  assert.match(say({ closesAt }), /^Registration closes on/);
  assert.match(
    say({ closesAt: '2027-01-02T07:59:00Z' }),
    /^Registration closed on Jan 1, 2027/,
  );
  assert.equal(say({ opensAt: '2027-01-01T00:00:00Z' }), '');
  assert.equal(openDatesText('Registration', null), undefined);
  assert.equal(opensLater({ opensAt: '2027-01-06T17:00:00Z' }, now), true);
  assert.equal(opensLater(null, now), false);
});

void test('the public page names the date that matters for joining', () => {
  const offering = {
    takesApplications: true,
    registrationOpen: false,
    registrationOpensAt: '2027-01-12T17:00:00Z',
    registrationClosesAt: null,
    applicationsOpenAt: null,
    applicationsCloseAt: closesAt,
    timeZone,
  };
  const label = (change: Partial<typeof offering>) =>
    offeringDates({ ...offering, ...change }, now)[0]?.label;
  assert.equal(label({}), 'Applications close');
  assert.equal(label({ takesApplications: false }), 'Registration opens');
  assert.equal(
    offeringDates(
      { ...offering, takesApplications: false, registrationOpen: true },
      now,
    ).length,
    0,
  );
});
