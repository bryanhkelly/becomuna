import assert from 'node:assert/strict';
import test from 'node:test';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

const DATABASE = 'becomuna_test_session_admin';
/** Ruth (guardian-a) may represent Ada (learner-a) under a seeded grant. */
const first = {
  subject: 'guardian-a',
  account: 'f1000000-0000-4000-8000-0000000000a2',
};
const other = { subject: 'learner-a' };
const delegatedGrant = 'f1000000-0000-4000-8000-0000000000b3';

void test(
  'account session inventory and remote revocation use real restricted session authority',
  disposableRun,
  async () => {
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({ database: DATABASE, poolMax: 2 });
      const { app, signIn } = api;
      const read = api.database.read;
      // Each session opens through the canonical identity sign-in.
      async function open(actor: { subject: string }) {
        const { sessionId, credential } = await signIn(actor.subject);
        assert.ok(sessionId && credential);
        return { sessionId, credential };
      }

      const current = await open(first);
      const remote = await open(first);
      const unrelated = await open(other);

      const url = '/api/v1/auth/sessions';
      const headers = (credential: string) => ({
        authorization: 'Bearer ' + credential,
      });
      const inventory = (credential: string, suffix = '') =>
        app.inject({
          method: 'GET',
          url: url + suffix,
          headers: headers(credential),
        });
      const revoke = (credential: string, id: string) =>
        app.inject({
          method: 'DELETE',
          url: url + '/' + id,
          headers: headers(credential),
        });
      type Item = { id: string; current: boolean; [key: string]: unknown };
      type Page = { items: Item[]; nextCursor: string | null };

      const one = await inventory(current.credential, '?limit=1');
      assert.equal(one.statusCode, 200, one.body);
      assert.equal(one.headers['cache-control'], 'no-store');
      const firstPage = one.json<Page>();
      assert.equal(firstPage.items.length, 1);
      assert.ok(firstPage.nextCursor);
      const next = await inventory(
        current.credential,
        '?limit=1&cursor=' + firstPage.nextCursor,
      );
      assert.equal(next.statusCode, 200, next.body);
      const secondPage = next.json<Page>();
      assert.equal(secondPage.nextCursor, null);
      const items = [...firstPage.items, ...secondPage.items];
      assert.deepEqual(
        items.map((row) => row.id).sort(),
        [current.sessionId, remote.sessionId].sort(),
      );
      assert.equal(
        items.find((row) => row.id === current.sessionId)?.current,
        true,
      );
      assert.equal(
        items.find((row) => row.id === remote.sessionId)?.current,
        false,
      );
      for (const row of items) {
        assert.deepEqual(
          Object.keys(row).sort(),
          [
            'id',
            'authenticationMethod',
            'authenticatedAt',
            'lastRecordedActivityAt',
            'expiresAt',
            'current',
            'managedDevice',
            'sharedDevice',
          ].sort(),
        );
      }
      assert.equal(
        (await revoke(current.credential, unrelated.sessionId)).statusCode,
        404,
      );
      assert.equal(
        (await revoke(current.credential, current.sessionId)).statusCode,
        409,
      );
      assert.equal(
        (await inventory(unrelated.credential)).json<Page>().items.length,
        1,
      );
      assert.equal(
        (await revoke(current.credential, remote.sessionId)).statusCode,
        204,
      );
      assert.equal(
        (await revoke(current.credential, remote.sessionId)).statusCode,
        204,
      );
      assert.equal((await inventory(remote.credential)).statusCode, 401);
      assert.equal(
        (await inventory(current.credential)).json<Page>().items.length,
        1,
      );
      assert.equal(
        read(
          `SELECT count(*) FROM public.audit_events WHERE action='auth_session.revoked' AND object_id='${remote.sessionId}' AND auth_session_id='${current.sessionId}';`,
        ),
        '1',
      );
      assert.equal(
        read(
          `SELECT count(*) FROM public.auth_session_contexts WHERE session_id='${remote.sessionId}' AND ended_at IS NULL;`,
        ),
        '0',
      );

      // A session operating under delegated representation cannot manage the
      // actor's or represented person's login inventory.
      const delegate = await open(first);
      const selected = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/context',
        headers: headers(delegate.credential),
        payload: { grantId: delegatedGrant },
      });
      assert.equal(selected.statusCode, 200, selected.body);
      const delegatedCredential = selected.json<{ credential: string }>()
        .credential;
      assert.ok(delegatedCredential);
      assert.equal((await inventory(delegatedCredential)).statusCode, 403);
      assert.equal(
        (await revoke(delegatedCredential, current.sessionId)).statusCode,
        403,
      );

      // Competing remote revocations serialize on the same two session rows.
      const competing = await open(first);
      const outcomes = await Promise.all([
        revoke(current.credential, competing.sessionId),
        revoke(competing.credential, current.sessionId),
      ]);
      assert.deepEqual(
        outcomes.map((response) => response.statusCode).sort(),
        [204, 401],
      );
      assert.equal(
        read(
          `SELECT count(*) FROM public.auth_sessions WHERE id IN ('${current.sessionId}','${competing.sessionId}') AND revoked_at IS NOT NULL;`,
        ),
        '1',
      );
      assert.equal((await inventory(unrelated.credential)).statusCode, 200);

      // Sign out of all other sessions keeps the caller and other accounts.
      const revokeOthers = (credential: string) =>
        app.inject({
          method: 'DELETE',
          url: url + '/others',
          headers: headers(credential),
        });
      const lead = await open(first);
      const laptop = await open(first);
      const phone = await open(first);
      assert.equal((await revokeOthers(delegatedCredential)).statusCode, 403);
      const expected = Number(
        read(
          `SELECT count(*) FROM public.auth_sessions WHERE account_id='${first.account}' AND id<>'${lead.sessionId}' AND revoked_at IS NULL AND expires_at>now();`,
        ),
      );
      assert.ok(expected >= 2);
      const everywhere = await revokeOthers(lead.credential);
      assert.equal(everywhere.statusCode, 200, everywhere.body);
      assert.equal(everywhere.headers['cache-control'], 'no-store');
      assert.deepEqual(everywhere.json(), { revokedCount: expected });
      assert.equal((await inventory(laptop.credential)).statusCode, 401);
      assert.equal((await inventory(phone.credential)).statusCode, 401);
      assert.equal((await revokeOthers(phone.credential)).statusCode, 401);
      const remaining = (await inventory(lead.credential)).json<Page>();
      assert.deepEqual(
        remaining.items.map((row) => row.id),
        [lead.sessionId],
      );
      assert.equal(
        (await inventory(unrelated.credential)).json<Page>().items.length,
        1,
      );
      assert.equal(
        read(
          `SELECT count(*) FROM public.audit_events WHERE action='auth_session.revoked' AND auth_session_id='${lead.sessionId}' AND details->>'scope'='all_other_sessions';`,
        ),
        String(expected),
      );
      assert.equal(
        read(
          `SELECT count(*) FROM public.auth_session_contexts WHERE session_id IN ('${laptop.sessionId}','${phone.sessionId}') AND ended_at IS NULL;`,
        ),
        '0',
      );
      // A retry has no second effect.
      assert.deepEqual((await revokeOthers(lead.credential)).json(), {
        revokedCount: 0,
      });
    } finally {
      await api?.close();
    }
  },
);
