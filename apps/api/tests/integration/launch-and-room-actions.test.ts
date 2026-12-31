import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  accountMailbox,
  approveLaunch,
  contextHeaders,
  foundSite,
  giveSiteAddress,
  platformOperator,
} from './support/builders.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

const launches =
  '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches' as const;
const launchPath = `${launches}/{launchId}` as const;

const inDays = (days: number, hours = 0) =>
  new Date(Date.now() + (days * 24 + hours) * 3_600_000).toISOString();

void test(
  'A site leader finishes a launch once it is approved and its tasks are done',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const api = await startDisposableApi({
      database: 'becomuna_test_finish_launch',
      app: mailbox.options,
      poolMax: 4,
    });
    try {
      const { client, credentials, database } = api;
      const operator = await platformOperator(api);
      const stranger = await foundSite(api, mailbox, {
        email: 'stranger@example.test',
        siteName: 'Elsewhere',
      });
      const site = await foundSite(api, mailbox, {
        email: 'founder@example.test',
        siteName: 'Harbor',
      });
      const { organizationId, operationId, siteId } = site;
      const scope = { organizationId, operationId, siteId };
      const headers = { 'X-Becomuna-Organization': organizationId };
      credentials.replace(site.credential);

      const started = await client.POST(launches, {
        headers,
        params: { path: scope },
        body: { idempotencyKey: 'finish-launch' },
      });
      assert.equal(started.response.status, 200);
      const launchId = started.data?.id ?? '';
      const path = { ...scope, launchId };
      const finish = (target = path) =>
        client.POST(`${launchPath}/completion`, {
          headers,
          params: { path: target },
        });
      const current = async () =>
        (
          await client.GET(`${launches}/current`, {
            headers,
            params: { path: scope },
          })
        ).data;
      const addTask = (title: string) =>
        client.POST(`${launchPath}/tasks`, {
          headers,
          params: { path },
          body: { title, idempotencyKey: title.replaceAll(' ', '-') },
        });
      const task = await addTask('Walk the fire exits');
      assert.equal(task.response.status, 200);
      assert.deepEqual(await current(), {
        launchId,
        completedLaunchId: null,
      });

      // The site is not approved yet.
      const unapproved = await finish();
      assert.equal(unapproved.response.status, 422);
      assert.match(unapproved.error?.message ?? '', /launch approval/);

      // Approved, with a task still to do.
      await approveLaunch(api, site, operator);
      const unfinished = await finish();
      assert.equal(unfinished.response.status, 422);
      assert.match(unfinished.error?.message ?? '', /tasks/);
      const done = await client.POST(
        `${launchPath}/tasks/{taskId}/completion`,
        {
          headers,
          params: { path: { ...path, taskId: task.data?.id ?? '' } },
        },
      );
      assert.equal(done.response.status, 200);

      // Someone else's launch, and one that does not exist.
      credentials.replace(stranger.credential);
      assert.ok([403, 404].includes((await finish()).response.status));
      credentials.replace(site.credential);
      assert.ok(
        [403, 404].includes(
          (await finish({ ...path, launchId: randomUUID() })).response.status,
        ),
      );
      assert.equal((await current())?.launchId, launchId);

      // Two requests at once finish it once, and so does asking again.
      for (const finished of [
        ...(await Promise.all([finish(), finish()])),
        await finish(),
      ]) {
        assert.equal(finished.response.status, 200);
        assert.deepEqual(finished.data, { id: launchId, state: 'completed' });
      }
      assert.equal(
        database.read(
          `SELECT count(*) FROM audit_events WHERE action='launch.completed' AND object_id='${launchId}' AND actor_id='${site.personId}'`,
        ),
        '1',
      );

      // It takes no more changes; its answers stay readable, and the site may
      // start another launch.
      assert.equal((await addTask('One more')).response.status, 422);
      assert.deepEqual(await current(), {
        launchId: null,
        completedLaunchId: launchId,
      });
      const overview = await client.GET(`${launchPath}/overview`, {
        headers,
        params: { path },
      });
      assert.equal(overview.data?.state, 'completed');
      const again = await client.POST(launches, {
        headers,
        params: { path: scope },
        body: { idempotencyKey: 'second-launch' },
      });
      assert.equal(again.response.status, 200);
      assert.deepEqual(await current(), {
        launchId: again.data?.id,
        completedLaunchId: launchId,
      });
    } finally {
      await api.close();
    }
  },
);

void test(
  'An organization retires a room once nothing ahead is booked in it',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const api = await startDisposableApi({
      database: 'becomuna_test_retire_room',
      app: mailbox.options,
      poolMax: 4,
    });
    try {
      const { client, credentials, database } = api;
      const stranger = await foundSite(api, mailbox, {
        email: 'stranger@example.test',
        siteName: 'Elsewhere',
      });
      const site = await foundSite(api, mailbox, {
        email: 'founder@example.test',
        siteName: 'Harbor',
      });
      const { organizationId, operationId, siteId } = site;
      const headers = { 'X-Becomuna-Organization': organizationId };
      const sitePath = { organizationId, siteId };
      credentials.replace(site.credential);

      await giveSiteAddress(api, sitePath);
      const spaceId = randomUUID();
      const created = await client.POST(
        '/api/v1/organizations/{organizationId}/spaces',
        {
          headers,
          params: { path: { organizationId } },
          body: {
            id: spaceId,
            siteId,
            name: 'Room 1',
            kind: 'classroom',
            capacity: 20,
          },
        },
      );
      assert.equal(created.response.status, 201);

      const retire = (id = spaceId) =>
        client.POST(
          '/api/v1/organizations/{organizationId}/spaces/{spaceId}/retirement',
          { headers, params: { path: { organizationId, spaceId: id } } },
        );
      const book = (eventId: string, startsAt: string, endsAt: string) =>
        client.PUT('/api/v1/organization-events/{eventId}', {
          headers: { ...headers, 'Idempotency-Key': eventId },
          params: { path: { eventId } },
          body: {
            operationId,
            purpose: 'organization',
            visibility: 'members',
            title: 'Staff meeting',
            startsAt,
            endsAt,
            timezone: 'America/New_York',
            siteId,
            spaceId,
          },
        });

      // A meeting ahead still needs the room.
      const eventId = randomUUID();
      const booked = await book(eventId, inDays(3), inDays(3, 1));
      assert.equal(booked.response.status, 200);
      const refused = await retire();
      assert.equal(refused.response.status, 422);
      assert.match(refused.error?.message ?? '', /still use this room/);
      const cancelled = await client.POST(
        '/api/v1/organization-events/{eventId}/cancellation',
        {
          headers,
          params: { path: { eventId } },
          body: { expectedRevision: booked.data?.revision ?? 0 },
        },
      );
      assert.equal(cancelled.response.status, 200);

      // Another organization's room, and one that does not exist.
      credentials.replace(stranger.credential);
      assert.ok([403, 404].includes((await retire()).response.status));
      const theirs = await client.POST(
        '/api/v1/organizations/{organizationId}/spaces/{spaceId}/retirement',
        {
          headers: { 'X-Becomuna-Organization': stranger.organizationId },
          params: {
            path: { organizationId: stranger.organizationId, spaceId },
          },
        },
      );
      assert.ok([403, 404].includes(theirs.response.status));
      credentials.replace(site.credential);
      assert.ok(
        [403, 404].includes((await retire(randomUUID())).response.status),
      );

      // Nothing is booked now. Asking twice retires it once.
      for (const retired of [await retire(), await retire()]) {
        assert.equal(retired.response.status, 200);
        assert.deepEqual(retired.data, {
          id: spaceId,
          siteId,
          name: 'Room 1',
          kind: 'classroom',
          status: 'retired',
          capacity: 20,
        });
      }
      assert.equal(
        database.read(
          `SELECT count(*) FROM audit_events WHERE action='space.retired' AND object_id='${spaceId}' AND actor_id='${site.personId}'`,
        ),
        '1',
      );

      // It takes no more bookings, and the directory shows it retired.
      const late = await book(randomUUID(), inDays(4), inDays(4, 1));
      assert.ok(late.response.status >= 400 && late.response.status < 500);
      const rooms = await client.GET(
        '/api/v1/organizations/{organizationId}/spaces',
        { headers, params: { path: { organizationId } } },
      );
      assert.deepEqual(
        rooms.data?.items.map(({ id, status }) => [id, status]),
        [[spaceId, 'retired']],
      );
    } finally {
      await api.close();
    }
  },
);

void test(
  'A session that was never held cannot be moved into a room retired since',
  disposableRun,
  async () => {
    const organizationId = 'f1000000-0000-4000-8000-000000000001';
    const siteId = 'f1000000-0000-4000-8000-000000000004';
    const operationId = 'f1000000-0000-4000-8000-000000000006';
    const minutes = (count: number) => inDays(0, count / 60);
    const api = await startDisposableApi({
      database: 'becomuna_test_retired_room_booking',
      poolMax: 2,
    });
    try {
      const { client, database } = api;
      const headers = contextHeaders(organizationId, operationId);
      await api.signIn('staff-a');
      await giveSiteAddress(api, { organizationId, siteId });
      const spaceId = randomUUID();
      const room = await client.POST(
        '/api/v1/organizations/{organizationId}/spaces',
        {
          headers,
          params: { path: { organizationId } },
          body: { id: spaceId, siteId, name: 'Elm room', kind: 'classroom' },
        },
      );
      assert.equal(room.response.status, 201);
      const placed = await client.POST('/api/v1/classes', {
        headers,
        body: {
          deploymentId: 'f1000000-0000-4000-8000-000000000010',
          title: 'Pottery',
          deliveryMode: 'onsite',
          sessionCount: 1,
          startsAt: minutes(-180),
          endsAt: inDays(7),
          idempotencyKey: randomUUID(),
        },
      });
      assert.equal(placed.response.status, 200);
      const classId = placed.data?.classId ?? '';
      const personId = 'f1000000-0000-4000-8000-000000000021';
      const role = await client.POST(
        '/api/v1/organizations/{organizationId}/role-assignments',
        {
          headers,
          params: { path: { organizationId } },
          body: {
            assignmentId: randomUUID(),
            personId,
            roleCode: 'room_facilitator',
            scopeKind: 'operation',
            scopeId: operationId,
          },
        },
      );
      assert.equal(role.response.status, 201);
      const hired = await client.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/staff-assignments',
        {
          headers,
          params: { path: { organizationId, operationId } },
          body: {
            assignmentId: randomUUID(),
            personId,
            role: 'facilitator',
            validFrom: minutes(-175),
          },
        },
      );
      assert.equal(hired.response.status, 200);
      const staffed = await client.POST(
        '/api/v1/classes/{classId}/staff-assignments',
        {
          headers,
          params: { path: { classId } },
          body: {
            assignmentId: randomUUID(),
            personId,
            role: 'facilitator',
            validFrom: minutes(-170),
          },
        },
      );
      assert.equal(staffed.response.status, 200);
      const occurrenceId = randomUUID();
      const [startsAt, endsAt] = [minutes(-120), minutes(-60)];
      const scheduled = await client.POST(
        '/api/v1/classes/{classId}/sessions',
        {
          headers,
          params: { path: { classId } },
          body: {
            occurrenceId,
            eventId: randomUUID(),
            calendarId: 'f1000000-0000-4000-8000-000000000040',
            title: 'Pottery',
            startsAt,
            endsAt,
          },
        },
      );
      assert.equal(scheduled.response.status, 200);
      const reserved = await client.POST(
        '/api/v1/class-sessions/{occurrenceId}/room-reservations',
        {
          headers,
          params: { path: { occurrenceId } },
          body: { spaceId, reservationId: randomUUID() },
        },
      );
      assert.equal(reserved.response.status, 200);

      // The booking is over, so the room can go, and the booking stays.
      const retired = await client.POST(
        '/api/v1/organizations/{organizationId}/spaces/{spaceId}/retirement',
        { headers, params: { path: { organizationId, spaceId } } },
      );
      assert.equal(retired.response.status, 200);
      const bookings = () =>
        database.read(
          `SELECT state||' '||(ends_at<now())::text FROM resource_reservations WHERE space_id='${spaceId}'`,
        );
      assert.equal(bookings(), 'confirmed true');

      const moved = await client.POST(
        '/api/v1/class-sessions/{occurrenceId}/reschedule',
        {
          headers,
          params: { path: { occurrenceId } },
          body: {
            expectedStart: startsAt,
            expectedEnd: endsAt,
            startsAt: inDays(1),
            endsAt: inDays(1, 1),
          },
        },
      );
      assert.equal(moved.response.status, 422);
      assert.match(moved.error?.message ?? '', /room is retired/);
      assert.equal(bookings(), 'confirmed true');
    } finally {
      await api.close();
    }
  },
);
