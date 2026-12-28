import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

const DATABASE = 'becomuna_test_product_activity';

void test(
  'activity HTTP ingestion persists, replays and reads back under restricted credentials',
  disposableRun,
  async () => {
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({ database: DATABASE, poolMax: 2 });
      const { app, database } = api;
      // Two seeded learners sign in; each acts as themself.
      const actors = [];
      for (const subject of ['learner-a', 'learner-b']) {
        const session = await api.signIn(subject);
        actors.push({
          credential: session.credential,
          actorId: session.personId,
          sessionId: session.sessionId,
          grantId: session.context.grantId,
        });
      }
      const first = actors[0]!;
      const second = actors[1]!;
      const countEvents = `SELECT count(*) FROM public.product_activity_events
        WHERE actor_person_id IN ('${first.actorId}','${second.actorId}')`;
      const url = '/api/v1/me/activity-events';
      const headers = { authorization: 'Bearer ' + first.credential };
      const batch = {
        sessionId: first.sessionId,
        grantId: first.grantId,
        clientInstanceId: randomUUID(),
        events: [
          { eventId: randomUUID(), kind: 'page_view', pageId: 'me.activity' },
          {
            eventId: randomUUID(),
            kind: 'action',
            pageId: 'me.activity',
            actionId: 'me.activity.next',
          },
        ],
      };
      const write = () =>
        app.inject({ method: 'POST', url, headers, payload: batch });
      const accepted = await write();
      assert.equal(accepted.statusCode, 200, accepted.body);
      assert.equal(accepted.headers['cache-control'], 'no-store');
      const receipt = accepted.json<{
        items: { eventId: string; id: string }[];
      }>();
      assert.equal(receipt.items.length, 2);
      const replay = await write();
      assert.equal(replay.statusCode, 200, replay.body);
      assert.deepEqual(replay.json(), receipt);
      const history = await app.inject({ method: 'GET', url, headers });
      assert.equal(history.statusCode, 200, history.body);
      const rows = history.json<{
        items: { id: string; pageId: string; kind: string }[];
      }>().items;
      assert.deepEqual(
        rows.map((row) => row.id).sort(),
        receipt.items.map((item) => item.id).sort(),
      );
      assert.ok(rows.every((row) => row.pageId === 'me.activity'));

      const other = await app.inject({
        method: 'GET',
        url,
        headers: { authorization: 'Bearer ' + second.credential },
      });
      assert.equal(other.statusCode, 200, other.body);
      assert.deepEqual(other.json(), { items: [] });
      const stale = await app.inject({
        method: 'POST',
        url,
        headers,
        payload: { ...batch, grantId: second.grantId },
      });
      assert.equal(stale.statusCode, 409);
      const invalid = await app.inject({
        method: 'POST',
        url,
        headers,
        payload: {
          ...batch,
          events: [{ ...batch.events[0], pageId: '/private/secret' }],
        },
      });
      assert.equal(invalid.statusCode, 400);
      assert.equal(invalid.headers['cache-control'], 'no-store');
      assert.equal(database.read(countEvents), '2');
      // Fill the rolling window without burdening the test with 118 individual HTTP round trips.
      const makeBatch = (count: number) => ({
        ...batch,
        events: Array.from({ length: count }, () => ({
          eventId: randomUUID(),
          kind: 'page_view',
          pageId: 'me.activity',
        })),
      });
      for (const count of [25, 25, 25, 25, 17]) {
        const more = await app.inject({
          method: 'POST',
          url,
          headers,
          payload: makeBatch(count),
        });
        assert.equal(more.statusCode, 200, more.body);
      }
      // 119 persisted events; a two-item batch would exceed the ceiling.
      const over = await app.inject({
        method: 'POST',
        url,
        headers,
        payload: makeBatch(2),
      });
      assert.equal(over.statusCode, 429, over.body);
      assert.equal(over.headers['cache-control'], 'no-store');
      assert.equal(over.headers['retry-after'], '60');
      assert.equal(database.read(countEvents), '119');
      // Concurrent writes competing for the last slot cannot both succeed.
      const contenders = await Promise.all(
        [makeBatch(1), makeBatch(1)].map((payload) =>
          app.inject({ method: 'POST', url, headers, payload }),
        ),
      );
      assert.deepEqual(
        contenders.map((item) => item.statusCode).sort(),
        [200, 429],
      );
      assert.equal(database.read(countEvents), '120');
      // Exact retry at capacity must still return the original receipts.
      const replayAtLimit = await write();
      assert.equal(replayAtLimit.statusCode, 200, replayAtLimit.body);
      assert.deepEqual(replayAtLimit.json(), receipt);
      // Retention: an observation past 90 days is removed by the next write,
      // whichever account makes it.
      const expiredId = receipt.items[0]?.id ?? '';
      database.admin(
        `UPDATE public.product_activity_events SET received_at = now() - interval '91 days' WHERE id = '${expiredId}'`,
      );
      const otherWrite = await app.inject({
        method: 'POST',
        url,
        headers: { authorization: 'Bearer ' + second.credential },
        payload: {
          ...makeBatch(1),
          sessionId: second.sessionId,
          grantId: second.grantId,
        },
      });
      assert.equal(otherWrite.statusCode, 200, otherWrite.body);
      assert.equal(
        database.read(
          `SELECT count(*) FROM public.product_activity_events WHERE id = '${expiredId}'`,
        ),
        '0',
      );
      // Erasure removes only the caller's own observations, with one audit row.
      const secondHeaders = { authorization: 'Bearer ' + second.credential };
      const erased = await app.inject({
        method: 'DELETE',
        url,
        headers: secondHeaders,
      });
      assert.equal(erased.statusCode, 200, erased.body);
      assert.deepEqual(erased.json(), { erasedCount: 1 });
      assert.equal(erased.headers['cache-control'], 'no-store');
      const erasedAgain = await app.inject({
        method: 'DELETE',
        url,
        headers: secondHeaders,
      });
      assert.deepEqual(erasedAgain.json(), { erasedCount: 0 });
      assert.equal(
        database.read(
          `SELECT count(*) FROM public.product_activity_events WHERE actor_person_id = '${second.actorId}'`,
        ),
        '0',
      );
      assert.equal(
        database.read(
          `SELECT count(*) FROM public.product_activity_events WHERE actor_person_id = '${first.actorId}'`,
        ),
        '119',
      );
      assert.equal(
        database.read(
          `SELECT count(*) FROM public.audit_events WHERE action = 'product_activity.erased' AND actor_id = '${second.actorId}'`,
        ),
        '2',
      );
      // The learner signs out.
      const signedOut = await app.inject({
        method: 'DELETE',
        url: '/api/v1/auth/sessions/current',
        headers,
      });
      assert.equal(signedOut.statusCode, 204, signedOut.body);
      const revoked = await app.inject({ method: 'GET', url, headers });
      assert.equal(revoked.statusCode, 401);
      assert.equal(revoked.headers['cache-control'], 'no-store');
    } finally {
      await api?.close();
    }
  },
);
