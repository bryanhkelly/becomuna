import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sessionWallTime,
  calendarDays,
  normalizeSession,
  scheduleInnerHtml,
  scheduleInteractionScript,
} from '../bundle/reference/schedule.mjs';

const item = { id: 'a', title: 'Class & workshop', kind: 'class' };
const session = {
  id: 's1',
  item: 'a',
  start: '2030-01-12T10:00:00',
  end: '2030-01-12T11:00:00',
  timezone: 'America/Los_Angeles',
  modality: 'local',
};
const ctx = {
  page: { title: 'Schedule', syntheticSessions: [session] },
  website: {
    items: [item],
    pages: [{ id: 'detail', intent: 'detail', items: ['a'] }],
  },
  pageHref: () => 'detail.html',
};

test('local wall time is preserved and offset-qualified instants are converted', () => {
  assert.equal(sessionWallTime(session.start, session.timezone), session.start);
  assert.equal(
    sessionWallTime('2030-01-12T18:00:00Z', session.timezone),
    session.start,
  );
  assert.equal(
    sessionWallTime('2030-01-12T01:00:00Z', session.timezone),
    '2030-01-11T17:00:00',
  );
});

test('calendar grid has actual days and weekday alignment, including leap years', () => {
  const jan = calendarDays('2030-01');
  assert.equal(jan.filter(Boolean).length, 31);
  assert.equal(jan.findIndex(Boolean), 2);
  assert.equal(calendarDays('2028-02').filter(Boolean).length, 29);
  assert.equal(calendarDays('2030-02').filter(Boolean).length, 28);
});

test('invalid dates, timezones, orphan items and reversed ranges fail', () => {
  const items = new Map([['a', item]]);
  for (const bad of [
    { start: '2030-02-30T10:00:00' },
    { timezone: 'Bad/Zone' },
    { item: 'missing' },
    { end: '2030-01-12T09:00:00' },
  ]) {
    assert.throws(() => normalizeSession({ ...session, ...bad }, items));
  }
});

test('calendar derives selectable session dates, escapes content, and has real navigation', () => {
  const html = scheduleInnerHtml('calendar', ctx);
  assert.match(html, /January 2030/);
  assert.match(html, /data-wt-date="2030-01-12"/);
  assert.doesNotMatch(html, /data-wt-date="2030-01-16"/);
  assert.match(html, /10:00 AM – 11:00 AM/);
  assert.match(html, /America\/Los_Angeles/);
  assert.match(
    html,
    /href="detail.html" data-activity-action="website.schedule.open">Class &amp; workshop/,
  );
  assert.match(html, /data-wt-schedule-controls hidden/);
});

test('agenda sorts actual records and does not invent dates for undated items', () => {
  const later = {
    ...session,
    id: 's2',
    start: '2030-02-01T10:00:00',
    end: '2030-02-01T11:00:00',
  };
  const html = scheduleInnerHtml('agenda', {
    ...ctx,
    page: { ...ctx.page, syntheticSessions: [later, session] },
  });
  assert.ok(html.indexOf('2030-01-12') < html.indexOf('2030-02-01'));
  const empty = scheduleInnerHtml('calendar', {
    ...ctx,
    page: { title: 'Schedule', items: ['a'] },
  });
  assert.match(empty, /Date not scheduled/);
  assert.doesNotMatch(empty, /data-wt-calendar-month/);
  assert.doesNotThrow(() => new Function(scheduleInteractionScript()));
});

test('ambiguous and skipped wall times require an offset; ordered instants remain valid', () => {
  assert.throws(
    () => sessionWallTime('2026-03-08T02:30', 'America/Los_Angeles'),
    /Nonexistent or ambiguous/,
  );
  assert.throws(
    () => sessionWallTime('2026-11-01T01:30', 'America/Los_Angeles'),
    /Nonexistent or ambiguous/,
  );
  const row = normalizeSession(
    {
      ...session,
      start: '2026-11-01T01:45:00-07:00',
      end: '2026-11-01T01:15:00-08:00',
    },
    new Map([['a', item]]),
  );
  assert.equal(row.endInstant - row.startInstant, 30 * 60 * 1000);
});
