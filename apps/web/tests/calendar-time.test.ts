import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import {
  inStartOrder,
  scheduledTimes,
  timeThere,
  withTimeThere,
} from '../src/lib/calendar-span.js';
import {
  addDays,
  clockAt,
  dateTimeInput,
  dayLabel,
  dayOf,
  dayRange,
  daysBetween,
  isDay,
  momentAt,
  momentOfInput,
  monthStart,
  sameClock,
  timeZoneLabel,
  today,
  weekStart,
  workspaceTimeZone,
} from '../src/lib/calendar-time.js';
import { localDayRange } from '../src/lib/daily-agenda.js';
import { setDisplayPreferences } from '../src/lib/format.js';
import { clashText } from '../src/lib/class-clashes.js';
import { localDaysRange } from '../src/lib/home-tasks.js';
import { lastDay } from '../src/lib/child-release.js';
import { futureInstant } from '../src/lib/future-instant.js';
import { dayGroup } from '../src/lib/messages.js';
import { snoozeUntil } from '../src/lib/notification-snooze.js';
import { organizationCalendarEntry } from '../src/lib/organization-events.js';
import {
  monthCalendarGrid,
  personalCalendarMonth,
  personalCalendarWeek,
} from '../src/lib/personal-calendar.js';

const hours = (range: { startsAt: string; endsAt: string }) =>
  (Date.parse(range.endsAt) - Date.parse(range.startsAt)) / 3_600_000;
const reader = (timeZone: string) =>
  setDisplayPreferences({ timeZone, locale: 'en-US' });
/** Formatters put a narrow space before AM and PM. */
const plain = (value: string | undefined) => value?.replace(/\s/g, ' ');

afterEach(() => setDisplayPreferences({}));

void test('one moment is a different day in different places', () => {
  const at = '2027-01-19T04:30:00Z';
  assert.equal(dayOf(at, 'America/New_York'), '2027-01-18');
  assert.equal(dayOf(at, 'UTC'), '2027-01-19');
  assert.deepEqual(clockAt(at, 'Pacific/Honolulu'), {
    date: '2027-01-18',
    time: '18:30',
    minute: 18 * 60 + 30,
  });
  assert.equal(today('Pacific/Guam', new Date(at)), '2027-01-19');
  assert.equal(
    clockAt('2027-01-18T05:00:00Z', 'America/New_York').time,
    '00:00',
  );
});

void test('a day is 23 or 25 hours long when clocks change', () => {
  const zone = 'America/New_York';
  assert.equal(hours(dayRange('2027-03-13', 1, zone)), 24);
  assert.equal(hours(dayRange('2027-03-14', 1, zone)), 23);
  assert.equal(hours(dayRange('2027-11-07', 1, zone)), 25);
  // Arizona keeps its clocks, wherever the reader's are.
  assert.equal(hours(dayRange('2027-03-14', 1, 'America/Phoenix')), 24);
  assert.deepEqual(dayRange('2027-03-14', 1, zone), {
    startsAt: '2027-03-14T05:00:00.000Z',
    endsAt: '2027-03-15T04:00:00.000Z',
  });
});

void test('a day begins at its first minute where clocks change at midnight', () => {
  // Santiago skips from midnight to 1 AM, and later shows 11 PM twice.
  assert.equal(
    dayRange('2026-09-06', 1, 'America/Santiago').startsAt,
    '2026-09-06T04:00:00.000Z',
  );
  assert.equal(hours(dayRange('2026-09-06', 1, 'America/Santiago')), 23);
  assert.equal(hours(dayRange('2026-04-04', 1, 'America/Santiago')), 25);
  // Havana shows midnight twice; the day begins at the first.
  assert.equal(hours(dayRange('2026-11-01', 1, 'America/Havana')), 25);
});

void test('skipped and repeated clock times match the database', () => {
  const at = (date: string, time: string, zone: string) =>
    momentAt(date, time, zone)?.toISOString();
  const zone = 'America/New_York';
  // `timestamp AT TIME ZONE` in PostgreSQL gives these same moments.
  assert.equal(at('2027-03-14', '02:30', zone), '2027-03-14T07:30:00.000Z');
  assert.equal(at('2026-11-01', '01:30', zone), '2026-11-01T06:30:00.000Z');
  assert.equal(at('2027-01-18', '18:00', zone), '2027-01-18T23:00:00.000Z');
  assert.equal(at('2027-03-14', '03:00', zone), '2027-03-14T07:00:00.000Z');
  assert.equal(at('2027-02-30', '09:00', zone), undefined);
  assert.equal(at('2027-02-03', '24:00', zone), undefined);
});

void test('days are counted on the calendar', () => {
  assert.equal(addDays('2027-03-13', 2), '2027-03-15');
  assert.equal(addDays('2027-01-01', -1), '2026-12-31');
  assert.equal(daysBetween('2027-03-13', '2027-03-15'), 2);
  assert.equal(monthStart('2027-01-31', 1), '2027-02-01');
  assert.equal(monthStart('2027-01-31', -1), '2026-12-01');
  assert.equal(weekStart('2027-01-18'), '2027-01-17');
  assert.equal(isDay('2028-02-29'), true);
  assert.equal(isDay('2027-02-29'), false);
  assert.equal(
    dayLabel('2027-01-18', { dateStyle: 'full' }, 'en-US'),
    'Monday, January 18, 2027',
  );
});

void test("a time is typed and shown on the place's own clock", () => {
  const typed = momentOfInput('2027-01-18T18:00', 'America/Denver');
  assert.equal(typed?.toISOString(), '2027-01-19T01:00:00.000Z');
  assert.equal(dateTimeInput(typed, 'America/Denver'), '2027-01-18T18:00');
  assert.equal(dateTimeInput(typed, 'America/New_York'), '2027-01-18T20:00');
  assert.equal(
    momentOfInput('2027-01-18T18:00:00-05:00', 'America/Denver')?.toISOString(),
    '2027-01-18T23:00:00.000Z',
  );
  assert.equal(momentOfInput(''), null);
  assert.equal(momentOfInput('tomorrow'), null);
});

void test('zones are named as people say them and compared by their clocks', () => {
  assert.equal(timeZoneLabel('America/New_York'), 'New York time');
  assert.equal(timeZoneLabel('UTC'), 'UTC');
  assert.equal(
    sameClock('2027-01-18T12:00:00Z', 'America/Denver', 'America/Phoenix'),
    true,
  );
  assert.equal(
    sameClock('2027-07-18T12:00:00Z', 'America/Denver', 'America/Phoenix'),
    false,
  );
  reader('America/Chicago');
  assert.equal(
    workspaceTimeZone({ timeZone: 'America/Denver' }),
    'America/Denver',
  );
  assert.equal(workspaceTimeZone({ timeZone: null }), 'America/Chicago');
});

void test('a class in another region shows the reader their time and the time there', () => {
  reader('America/New_York');
  const times = scheduledTimes(
    '2027-01-19T01:00:00Z',
    '2027-01-19T03:00:00Z',
    'timed',
    'America/Denver',
  );
  assert.equal(times.date, '2027-01-18');
  assert.equal(plain(times.timeLabel), '8:00 PM – 10:00 PM');
  assert.equal(plain(times.there), '6:00 PM – 8:00 PM Denver time');
  assert.equal(times.startMinute, 20 * 60);
  // Nothing extra when both clocks agree.
  assert.equal(
    timeThere(
      '2027-01-19T01:00:00Z',
      '2027-01-19T03:00:00Z',
      'America/Detroit',
    ),
    undefined,
  );
  // Another day there is named, for a class and for a deadline.
  reader('Europe/London');
  assert.match(
    plain(
      timeThere(
        '2027-01-19T01:00:00Z',
        '2027-01-19T03:00:00Z',
        'America/Denver',
      ),
    )!,
    /^Jan 18, 2027, 6:00 PM/,
  );
  const due = scheduledTimes(
    '2027-01-19T06:59:00Z',
    '2027-01-19T06:59:00Z',
    'due',
    'America/Denver',
  );
  assert.equal(due.date, '2027-01-19');
  assert.match(plain(due.there)!, /^Jan 18, 2027, 11:59 PM Denver time$/);
});

void test('a weekly class keeps its clock there while the reader without daylight saving sees it move', () => {
  reader('America/Phoenix');
  const start = (day: string) =>
    plain(
      scheduledTimes(
        momentAt(day, '18:00', 'America/New_York')!.toISOString(),
        momentAt(day, '19:00', 'America/New_York')!.toISOString(),
        'timed',
        'America/New_York',
      ).timeLabel,
    );
  assert.equal(start('2027-03-08'), '4:00 PM – 5:00 PM');
  assert.equal(start('2027-03-15'), '3:00 PM – 4:00 PM');
});

void test("the reader's lists use the reader's day, not the device's", () => {
  const now = new Date('2027-01-19T03:00:00Z');
  reader('America/Los_Angeles');
  assert.deepEqual(localDayRange(now), {
    startsAt: '2027-01-18T08:00:00.000Z',
    endsAt: '2027-01-19T08:00:00.000Z',
  });
  assert.equal(
    localDaysRange(new Date('2027-03-14T18:00:00Z'), 1, 1).endsAt,
    '2027-03-16T07:00:00.000Z',
  );
  reader('Asia/Tokyo');
  assert.equal(localDayRange(now).startsAt, '2027-01-18T15:00:00.000Z');
  assert.equal(
    snoozeUntil('snooze-tomorrow', now)?.toISOString(),
    '2027-01-19T23:00:00.000Z',
  );
});

void test('a deadline typed for the end of a day is that day in the reader zone', () => {
  reader('America/Denver');
  assert.equal(
    futureInstant('2027-01-17T23:59', Date.parse('2027-01-01T00:00:00Z')),
    '2027-01-18T06:59:00.000Z',
  );
  assert.equal(
    lastDay('2027-03-14', new Date('2027-03-01T00:00:00Z')).validTo,
    '2027-03-15T05:59:59.000Z',
  );
});

void test('months and weeks begin at midnight in the reader zone', () => {
  reader('America/New_York');
  assert.deepEqual(
    [
      personalCalendarMonth('2027-03-31').startsAt,
      personalCalendarMonth('2027-03-31').endsAt,
    ],
    ['2027-03-01T05:00:00.000Z', '2027-04-01T04:00:00.000Z'],
  );
  const week = personalCalendarWeek('2027-03-14');
  assert.equal(hours(week), 167);
  assert.deepEqual(
    week.days.map((day) => day.date.slice(-2)),
    ['14', '15', '16', '17', '18', '19', '20'],
  );
  const { cells } = monthCalendarGrid('2027-01-18');
  assert.equal(
    cells.findIndex((cell) => cell?.date === '2027-01-01'),
    5,
  );
  assert.equal(cells.filter(Boolean).length, 31);
});

void test('messages are grouped by calendar day across a clock change', () => {
  reader('America/New_York');
  // 23 hours and 45 minutes earlier, and yet two days before.
  const now = new Date('2027-03-15T04:15:00Z');
  assert.equal(dayGroup('2027-03-15T04:05:00Z', now), 'Today');
  assert.equal(dayGroup('2027-03-14T05:30:00Z', now), 'Yesterday');
  assert.equal(dayGroup('2027-03-14T04:30:00Z', now), 'Last 7 days');
});

void test("an organization event sits on the reader's day and says the time there", () => {
  reader('America/New_York');
  const entry = organizationCalendarEntry({
    id: 'event',
    purpose: 'community',
    visibility: 'public',
    publicationState: 'published',
    state: 'scheduled',
    title: 'Open house',
    startsAt: '2027-01-19T06:00:00Z',
    endsAt: '2027-01-19T08:30:00Z',
    timezone: 'America/Los_Angeles',
  });
  assert.equal(entry.date, '2027-01-19');
  assert.equal(entry.endDate, undefined);
  assert.equal(plain(entry.timeLabel), '1:00 AM – 3:30 AM');
  assert.match(
    plain(entry.description)!,
    /Jan 18, 2027, 10:00 PM – 12:30 AM Los Angeles time$/,
  );
});

void test('a closed day is the day where it was declared, for every reader', () => {
  const day = (startsAt: string, endsAt: string) =>
    scheduledTimes(startsAt, endsAt, 'all-day', 'America/Los_Angeles');
  for (const zone of ['Pacific/Honolulu', 'America/New_York', 'Asia/Tokyo']) {
    reader(zone);
    assert.deepEqual(day('2027-01-19T08:00:00Z', '2027-01-20T08:00:00Z'), {
      date: '2027-01-19',
      timeLabel: 'All day',
    });
    // Three days, over the start of daylight saving time.
    assert.deepEqual(day('2027-03-13T08:00:00Z', '2027-03-16T07:00:00Z'), {
      date: '2027-03-13',
      timeLabel: 'All day',
      endDate: '2027-03-15',
    });
  }
});

void test('class sessions are listed in the order they happen', () => {
  const at = (startsAt: string | null) => ({ startsAt });
  assert.deepEqual(
    inStartOrder([
      at(null),
      at('2027-01-19T02:00:00.000Z'),
      at('2026-12-31T18:00:00-08:00'),
      at('2027-01-01T01:00:00.000Z'),
    ]).map((item) => item.startsAt),
    [
      '2027-01-01T01:00:00.000Z',
      '2026-12-31T18:00:00-08:00',
      '2027-01-19T02:00:00.000Z',
      null,
    ],
  );
});

void test('the time there is added only when the clocks differ', () => {
  const start = '2027-01-19T01:00:00.000Z';
  const end = '2027-01-19T03:00:00.000Z';
  reader('America/Denver');
  const near = withTimeThere('Class', start, end, 'America/Denver');
  assert.equal(near, 'Class');
  assert.match(
    withTimeThere('Class', start, end, 'Asia/Kolkata'),
    /^Class \(.*6:30.AM – 8:30.AM .+\)$/,
  );
});

void test('a clash says who and what, and never describes a private booking', () => {
  const clash = {
    key: 'k',
    kind: 'staff' as const,
    personName: 'Grace Teacher',
    title: null,
    startsAt: null,
    endsAt: null,
    timezone: null,
  };
  const zone = 'America/Denver';
  assert.equal(clashText(clash, zone), 'Grace Teacher is already booked then.');
  assert.match(
    clashText(
      {
        ...clash,
        title: 'Essays',
        startsAt: '2027-01-19T01:00:00.000Z',
        endsAt: '2027-01-19T03:00:00.000Z',
      },
      zone,
    ),
    /^Grace Teacher is teaching Essays, Jan 18, 2027.*6:00.PM – 8:00.PM\.$/,
  );
  assert.equal(
    clashText({ ...clash, kind: 'closure', title: 'Founders day' }, zone),
    'Founders day: no classes that day.',
  );
});
