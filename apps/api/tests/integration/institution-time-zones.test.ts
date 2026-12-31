import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { contextHeaders, offerProgram } from './support/builders.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

const ORGANIZATION = 'f1000000-0000-4000-8000-000000000001';
const OPERATION = 'f1000000-0000-4000-8000-000000000006';
const HALL = 'f1000000-0000-4000-8000-000000000004';
const ZONE = 'America/Los_Angeles';

const clock = (at: string | Date, timeZone: string) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(at));
  const part = (type: string) =>
    parts.find((item) => item.type === type)?.value ?? '';
  return {
    date: `${part('year')}-${part('month')}-${part('day')}`,
    time: `${part('hour')}:${part('minute')}`,
  };
};
const day = 86_400_000;

/** 3 PM at the site on the day before its clocks next change. */
function beforeClockChange(): { startsAt: Date; hours: number } {
  const noon = Math.ceil(Date.now() / day) * day + 23 * 3_600_000;
  for (let offset = 3; offset < 370; offset += 1) {
    const at = new Date(noon + offset * day);
    const now = clock(at, ZONE).time;
    const next = clock(new Date(at.getTime() + day), ZONE).time;
    if (now === next) continue;
    const back = (Number(now.slice(0, 2)) - 15) * 3_600_000;
    return {
      startsAt: new Date(at.getTime() - back),
      hours: next > now ? 23 : 25,
    };
  }
  throw new Error('The zone keeps its clocks.');
}

// Rooms in another region, both halves of the year, a family's calendar and a
// diploma's date are proven in scenarios/institution_time_zones.sql.
void test(
  "days and clock times follow the institution's own time zone",
  disposableRun,
  async () => {
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({
        database: 'becomuna_test_institution_time_zones',
      });
      const { client, signIn } = api;
      const headers = contextHeaders(ORGANIZATION, OPERATION);
      const zoneOf = async (selected: Record<string, string>) => {
        const session = await client.GET('/api/v1/auth/sessions/current', {
          headers: selected,
        });
        assert.equal(
          session.response.status,
          200,
          JSON.stringify(session.error),
        );
        return session.data?.workspace.timeZone;
      };
      await signIn('staff-a');
      assert.equal(await zoneOf(headers), ZONE);

      // The organization opens a site in another region.
      const annex = randomUUID();
      const opened = await client.POST(
        '/api/v1/organizations/{organizationId}/sites',
        {
          params: { path: { organizationId: ORGANIZATION } },
          body: {
            id: annex,
            operationId: OPERATION,
            name: 'Eastern annex',
            kind: 'physical',
            timezone: 'America/New_York',
          },
        },
      );
      assert.equal(opened.response.status, 201, JSON.stringify(opened.error));
      assert.equal(await zoneOf(headers), ZONE);
      assert.equal(
        await zoneOf({ ...headers, 'x-becomuna-site': annex }),
        'America/New_York',
      );

      // A class on consecutive days keeps its clock time over the change.
      const { deploymentId } = await offerProgram(api, {
        operationId: OPERATION,
        title: 'Evening program',
        key: 'evening',
        siteIds: [HALL],
      });
      const { startsAt, hours } = beforeClockChange();
      const placement = (endsAt: Date) =>
        client.POST('/api/v1/classes', {
          headers,
          body: {
            deploymentId,
            title: 'Across the clock change',
            deliveryMode: 'onsite',
            sessionCount: 3,
            startsAt: startsAt.toISOString(),
            endsAt: endsAt.toISOString(),
            idempotencyKey: `placed-${endsAt.toISOString()}`,
          },
        });
      const lastEnds = startsAt.getTime() + (hours + 24 + 1) * 3_600_000;
      const placed = await placement(new Date(lastEnds));
      assert.equal(placed.response.status, 200, JSON.stringify(placed.error));
      const sessions = api.database
        .read(
          `SELECT to_char(e.starts_at AT TIME ZONE '${ZONE}','YYYY-MM-DD HH24:MI')
           FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id
           WHERE s.class_id='${placed.data?.classId}' ORDER BY e.starts_at`,
        )
        .split('\n');
      assert.deepEqual(
        sessions.map((item) => item.slice(11)),
        ['15:00', '15:00', '15:00'],
      );
      assert.equal(new Set(sessions.map((item) => item.slice(0, 10))).size, 3);
      const short = await placement(new Date(lastEnds - 60_000));
      assert.equal(short.response.status, 422, JSON.stringify(short.error));

      // A closed day is the institution's day, and the calendar says whose.
      const closureId = randomUUID();
      const closed = clock(new Date(Date.now() + 10 * day), ZONE).date;
      const closure = await client.PUT('/api/v1/school-closures/{closureId}', {
        headers,
        params: { path: { closureId } },
        body: {
          operationId: OPERATION,
          name: 'Staff day',
          kind: 'staff_day',
          startsOn: closed,
          endsOn: closed,
          timezone: (await zoneOf(headers)) ?? '',
        },
      });
      assert.equal(closure.response.status, 200, JSON.stringify(closure.error));
      const calendar = () =>
        client.GET('/api/v1/workspaces/calendar', {
          headers,
          params: {
            query: {
              operationId: OPERATION,
              startsAt: new Date().toISOString(),
              endsAt: new Date(Date.now() + 30 * day).toISOString(),
              limit: 99,
            },
          },
        });
      const listed = await calendar();
      assert.equal(listed.response.status, 200, JSON.stringify(listed.error));
      const entry = listed.data?.items.find(
        (item) => item.recordId === closureId,
      );
      assert.equal(entry?.timezone, ZONE);
      assert.deepEqual(clock(entry?.startsAt ?? '', ZONE), {
        date: closed,
        time: '00:00',
      });

      // Attendance is counted up to today at the program's sites.
      const summary = (to: string) =>
        client.GET('/api/v1/daily-attendance/period-summary', {
          headers,
          params: { query: { operationId: OPERATION, from: to, to } },
        });
      const eastern = clock(new Date(), 'America/New_York').date;
      const counted = await summary(eastern);
      assert.equal(counted.response.status, 200, JSON.stringify(counted.error));
      const ahead = clock(new Date(Date.now() + 2 * day), 'UTC').date;
      assert.equal((await summary(ahead)).response.status, 422);

      // Nobody from elsewhere reads this workspace's calendar or its zone.
      await signIn('outsider');
      assert.ok([403, 404].includes((await calendar()).response.status));
      const foreign = await client.GET('/api/v1/auth/sessions/current', {
        headers,
      });
      assert.notEqual(foreign.data?.workspace.timeZone, ZONE);
      assert.ok([403, 404].includes((await summary(eastern)).response.status));
    } finally {
      await api?.close();
    }
  },
);
