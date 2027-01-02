import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';
import {
  grantMediaRole,
  platformVideo,
  signCallback,
} from './support/video.js';

const harbor = {
  id: 'f1000000-0000-4000-8000-000000000001',
  operation: 'f1000000-0000-4000-8000-000000000006',
  event: randomUUID(),
  manager: 'staff-a',
};
const fields = {
  id: 'f1000000-0000-4000-8000-000000000002',
  operation: 'f1000000-0000-4000-8000-000000000007',
  event: randomUUID(),
  manager: 'outsider',
};
const settings = {
  LIVEKIT_URL: platformVideo.serverUrl,
  LIVEKIT_API_KEY: platformVideo.apiKey,
  LIVEKIT_API_SECRET: platformVideo.apiSecret,
  // Settings of earlier releases, which pointed video at one organization.
  LIVEKIT_OWNER_ORGANIZATION_ID: fields.id,
  LIVEKIT_PROVIDER_CONNECTION_ID: 'f3180000-0000-4000-8000-000000000009',
};

void test(
  'Two organizations hold video meetings on the platform’s one LiveKit project, each in its own rooms',
  disposableRun,
  async (t) => {
    const saved = Object.keys(settings).map(
      (name) => [name, process.env[name]] as const,
    );
    Object.assign(process.env, settings);
    t.after(() => {
      for (const [name, value] of saved) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    });
    // LiveKit, as the API calls it.
    const ended: string[] = [];
    const request = globalThis.fetch;
    t.mock.method(
      globalThis,
      'fetch',
      (url: string | URL | Request, init?: RequestInit) => {
        const address = new URL(url instanceof Request ? url.url : url);
        if (address.hostname !== 'media.test.invalid')
          return request(url, init);
        if (address.pathname.endsWith('/DeleteRoom'))
          ended.push(
            (JSON.parse(init?.body as string) as { room: string }).room,
          );
        return Promise.resolve(Response.json({}));
      },
    );
    const api = await startDisposableApi({
      database: 'becomuna_test_platform_video',
      // No worker login or target is given: the API makes its own.
      app: (database) => {
        grantMediaRole(database);
        return {};
      },
    });
    const { baseUrl, client, database, selectOrganization, signIn } = api;
    const account = '/api/v1/organizations/{organizationId}/native-media';
    const video = '/api/v1/me/calendar/events/{eventId}/video';
    const at = (organization: typeof harbor) => ({
      params: { path: { eventId: organization.event } },
    });
    const as = async (organization: typeof harbor) => {
      await signIn(organization.manager);
      selectOrganization(organization.id);
    };
    const join = (organization: typeof harbor, key: string) =>
      client.POST(`${video}/join`, {
        ...at(organization),
        body: { idempotencyKey: key },
      });
    const callback = async (event: object) => {
      const body = Buffer.from(JSON.stringify(event));
      return fetch(`${baseUrl}/api/v1/provider-callbacks/livekit`, {
        method: 'POST',
        headers: {
          'content-type': 'application/webhook+json',
          authorization: await signCallback(body),
        },
        body,
      });
    };
    /** Room, person and the organization that holds the room. */
    const meeting = (organization: typeof harbor) => {
      const [room = '', identity = '', owner = ''] = database
        .read(
          `SELECT mr.provider_room_name,mc.provider_identity,mr.owner_id
             FROM native_meeting_room_instances mr
             JOIN event_virtual_meetings evm ON evm.id=mr.association_id
             JOIN native_meeting_connections mc ON mc.room_instance_id=mr.id
            WHERE evm.event_id='${organization.event}'`,
        )
        .split('|');
      return { room, identity, owner };
    };
    const observedBy = (eventId: string) =>
      database.read(
        `SELECT mr.owner_id FROM native_media_observations o
           JOIN native_meeting_room_instances mr ON mr.id=o.room_instance_id
           JOIN provider_connections pc ON pc.id=o.provider_connection_id
            AND pc.owner_id=mr.owner_id
          WHERE o.provider_event_id='${eventId}'`,
      );

    try {
      // Each organization has video without turning it on, and joins its own event.
      for (const organization of [harbor, fields]) {
        await as(organization);
        const event = {
          params: { path: { eventId: organization.event } },
          headers: { 'X-Becomuna-Organization': organization.id },
        };
        const created = await client.PUT(
          '/api/v1/organization-events/{eventId}',
          {
            ...event,
            body: {
              operationId: organization.operation,
              purpose: 'community',
              visibility: 'members',
              title: 'Town hall',
              startsAt: new Date(Date.now() + 2 * 60_000).toISOString(),
              endsAt: new Date(Date.now() + 60 * 60_000).toISOString(),
              timezone: 'UTC',
              publish: true,
            },
          },
        );
        assert.equal(
          created.response.status,
          200,
          JSON.stringify(created.error),
        );
        assert.equal(created.data?.publicationState, 'published');
        // A repeating event is live at once too, and repeating the request is safe.
        const minute = Math.floor(Date.now() / 60_000);
        const series = {
          params: { path: { seriesId: randomUUID() } },
          headers: event.headers,
          body: {
            operationId: organization.operation,
            purpose: 'community' as const,
            visibility: 'members' as const,
            title: 'Weekly check-in',
            startsAt: new Date((minute + 90) * 60_000).toISOString(),
            endsAt: new Date((minute + 120) * 60_000).toISOString(),
            timezone: 'UTC',
            publish: true,
            frequency: 'weekly' as const,
            interval: 1,
            count: 2,
          },
        };
        for (let attempt = 0; attempt < 2; attempt++) {
          const repeated = await client.PUT(
            '/api/v1/organization-event-series/{seriesId}',
            series,
          );
          assert.equal(
            repeated.response.status,
            200,
            JSON.stringify(repeated.error),
          );
          for (const occurrence of repeated.data?.occurrences ?? []) {
            const read = await client.GET(
              '/api/v1/organization-events/{eventId}',
              {
                params: { path: { eventId: occurrence.eventId } },
                headers: event.headers,
              },
            );
            assert.equal(read.data?.publicationState, 'published');
            assert.equal(read.data?.revision, 2);
          }
          assert.equal(repeated.data?.occurrences.length, 2);
        }
        const path = { params: { path: { organizationId: organization.id } } };
        const before = await client.GET(account, path);
        assert.equal(before.data?.configured, true);
        assert.equal(before.data.state, 'active');
        const offered = async () =>
          (await client.GET(video, at(organization))).data?.nativeAvailable;
        assert.equal(await offered(), true);
        // A manager may turn it off, also before the first meeting.
        if (organization === fields) {
          const off = await client.POST(`${account}/revoke`, path);
          assert.equal(off.data?.state, 'revoked', JSON.stringify(off.error));
          assert.equal(await offered(), false);
          assert.equal(
            (await client.POST(video, at(organization))).response.status,
            422,
          );
          const on = await client.PUT(account, path);
          assert.equal(on.data?.state, 'active', JSON.stringify(on.error));
        }
        const added = await client.POST(video, at(organization));
        assert.equal(added.response.status, 200, JSON.stringify(added.error));
        const joined = await join(organization, `video-${organization.id}`);
        assert.equal(joined.response.status, 200, JSON.stringify(joined.error));
        assert.equal(
          new URL(joined.data?.serverUrl ?? '').host,
          'media.test.invalid',
        );
        const claims = JSON.parse(
          Buffer.from(
            joined.data?.participantToken.split('.')[1] ?? '',
            'base64url',
          ).toString(),
        ) as { iss: string; video: { room: string } };
        assert.equal(claims.iss, platformVideo.apiKey);
        assert.equal(claims.video.room, meeting(organization).room);
      }
      const ours = meeting(harbor);
      const theirs = meeting(fields);
      assert.equal(ours.owner, harbor.id);
      assert.equal(theirs.owner, fields.id);
      assert.notEqual(ours.room, theirs.room);
      assert.equal(
        database.read(
          `SELECT count(DISTINCT owner_id)||'|'||count(*) FROM provider_connections WHERE provider='native'`,
        ),
        '2|2',
      );

      // Neither manager reaches the other organization's room, whatever
      // organization they name, nor its video settings.
      for (const [organization, other] of [
        [harbor, fields],
        [fields, harbor],
      ] as const) {
        await as(organization);
        for (const selected of [organization.id, other.id]) {
          selectOrganization(selected);
          for (const refused of [
            await client.GET(video, at(other)),
            await client.POST(video, at(other)),
            await join(other, `other-${organization.id}`),
            await client.POST(`${video}/removal`, at(other)),
            await client.GET(account, {
              params: { path: { organizationId: other.id } },
            }),
          ])
            assert.ok(
              [403, 404].includes(refused.response.status),
              String(refused.response.status),
            );
        }
      }

      // A signed event belongs to the organization whose room it names, even
      // when its payload names another.
      const event = (
        id: string,
        room: string,
        identity: string,
        extra: object = {},
      ) => ({
        id,
        event: 'participant_joined',
        createdAt: String(Math.floor(Date.now() / 1000)),
        room: { name: room, sid: 'RM_test' },
        participant: { identity, sid: 'PA_test' },
        ...extra,
      });
      assert.equal(
        (await callback(event('EV_harbor', ours.room, ours.identity))).status,
        204,
      );
      assert.equal(
        (
          await callback(
            event('EV_fields', theirs.room, theirs.identity, {
              ownerOrganizationId: harbor.id,
              metadata: harbor.id,
            }),
          )
        ).status,
        204,
      );
      assert.equal(observedBy('EV_harbor'), harbor.id);
      assert.equal(observedBy('EV_fields'), fields.id);

      // A person of one organization is not in the other's room, and a room
      // nobody stored is nobody's.
      for (const [id, room, identity] of [
        ['EV_mixed', ours.room, theirs.identity],
        ['EV_unknown', `bc-room-${'0'.repeat(64)}`, ours.identity],
      ] as const) {
        const refused = await callback(event(id, room, identity));
        assert.ok(refused.status >= 400, `${id}: ${refused.status}`);
        assert.equal(observedBy(id), '');
      }

      // The API itself ends the rooms of both at LiveKit.
      for (const organization of [harbor, fields]) {
        await as(organization);
        assert.equal(
          (await client.POST(`${video}/removal`, at(organization))).response
            .status,
          200,
        );
      }
      for (let tries = 0; ended.length < 2 && tries < 100; tries++)
        await wait(100);
      assert.deepEqual(ended.sort(), [ours.room, theirs.room].sort());

      // The media role reads no table, and request handling cannot use it.
      const queryAs = (role: string, sql: string) => () =>
        database.read(`SET ROLE ${role}; ${sql}`);
      assert.throws(
        queryAs(
          'becomuna_api_media',
          'SELECT 1 FROM native_meeting_room_instances',
        ),
        /permission denied/,
      );
      assert.throws(
        queryAs(
          'becomuna_app',
          'SELECT * FROM becomuna_auth.claim_native_media_enforcements(1)',
        ),
        /permission denied/,
      );
    } finally {
      await api.close();
    }
  },
);
