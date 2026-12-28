import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { contextHeaders, grantAndAcceptRoles } from './support/builders.js';
import {
  adminPsql,
  disposableRun,
  startDisposableApi,
} from './support/disposable-api.js';

const organizationId = 'f1000000-0000-4000-8000-000000000001';
const siteId = 'f1000000-0000-4000-8000-000000000004';
const operationId = 'f1000000-0000-4000-8000-000000000006';
/** Works for no organization until given a role at the first site. */
const uma = 'f1000000-0000-4000-8000-000000000027';
const structure = '/api/v1/organizations/{organizationId}/structure';

void test(
  'an organization says how many sites and operations it uses, and site staff can be invited to its events',
  disposableRun,
  async () => {
    const api = await startDisposableApi({
      database: 'becomuna_test_org_structure',
    });
    try {
      // 0231 and 0232 are candidates until 0229 and 0230 are registered.
      for (const candidate of [
        'event-people-across-scopes.sql',
        'organization-structure.sql',
      ])
        adminPsql(
          api.database.name,
          '',
          fileURLToPath(
            new URL(
              `../../../../packages/database/schema/candidates/${candidate}`,
              import.meta.url,
            ),
          ),
        );
      const { client, signIn } = api;
      const headers = contextHeaders(organizationId);
      const params = { path: { organizationId } };
      const read = () => client.GET(structure, { headers, params });
      const answer = (multipleSites: boolean, multipleOperations: boolean) =>
        client.PUT(structure, {
          headers,
          params,
          body: { multipleSites, multipleOperations },
        });
      const refused = (result: { response: Response }) =>
        assert.ok(
          [403, 404].includes(result.response.status),
          `status ${result.response.status}`,
        );

      // Someone outside the organization reads nothing.
      await signIn('outsider');
      refused(await read());

      // One of each, and not asked yet.
      await signIn('staff-a');
      assert.deepEqual((await read()).data, {
        organizationId,
        multipleSites: false,
        multipleOperations: false,
        siteCount: 1,
        operationCount: 1,
        onlySiteId: siteId,
        onlyOperationId: operationId,
        answeredAt: null,
      });

      // Answering No is an answer; repeating it records nothing more.
      const single = await answer(false, false);
      assert.equal(single.response.status, 200, JSON.stringify(single.error));
      assert.ok(single.data?.answeredAt);
      assert.deepEqual((await answer(false, false)).data, single.data);
      assert.equal(
        api.database.read(
          `SELECT count(*) FROM audit_events WHERE action='organization.structure.changed'`,
        ),
        '1',
      );

      // Yes to one level leaves the other alone, and can be undone while
      // there is still one of it.
      const several = (await answer(true, false)).data;
      assert.equal(several?.multipleSites, true);
      assert.equal(several.multipleOperations, false);
      assert.equal(several.onlyOperationId, operationId);
      assert.equal((await answer(false, false)).data?.multipleSites, false);

      // A second site counts whatever was answered, and blocks a No.
      const added = await client.POST(
        '/api/v1/organizations/{organizationId}/sites',
        {
          headers,
          params,
          body: {
            id: randomUUID(),
            operationId,
            name: 'Second hall',
            kind: 'physical',
            timezone: 'America/Los_Angeles',
          },
        },
      );
      assert.equal(added.response.status, 201, JSON.stringify(added.error));
      const grown = (await read()).data;
      assert.equal(grown?.multipleSites, true);
      assert.equal(grown.siteCount, 2);
      assert.equal(grown.onlySiteId, null);
      assert.equal((await answer(false, false)).response.status, 422);

      // An event of the operation does not find someone with no role here.
      const eventId = randomUUID();
      const starts = Date.now() + 2 * 86_400_000;
      const event = await client.PUT('/api/v1/organization-events/{eventId}', {
        headers,
        params: { path: { eventId } },
        body: {
          operationId,
          title: 'Open evening',
          purpose: 'community',
          visibility: 'members',
          startsAt: new Date(starts).toISOString(),
          endsAt: new Date(starts + 3_600_000).toISOString(),
          timezone: 'America/Los_Angeles',
        },
      });
      assert.ok(event.response.ok, JSON.stringify(event.error));
      const search = async () =>
        (
          await client.GET('/api/v1/organization-events/invitee-candidates', {
            headers,
            params: { query: { operationId, query: 'uma' } },
          })
        ).data?.items;
      const invite = () =>
        client.PUT(
          '/api/v1/organization-events/{eventId}/invitees/{personId}',
          { headers, params: { path: { eventId, personId: uma } } },
        );
      assert.deepEqual(await search(), []);
      assert.equal((await invite()).response.ok, false);

      // Teaching at one site makes them part of it: they read the structure
      // but cannot change it, and are found and invited.
      await grantAndAcceptRoles(api, {
        organizationId,
        grantor: 'staff-a',
        grantee: 'outsider',
        personId: uma,
        grants: [
          {
            assignmentId: randomUUID(),
            roleCode: 'teacher',
            scopeKind: 'site',
            scopeId: siteId,
          },
        ],
      });
      assert.equal((await read()).data?.siteCount, 2);
      refused(await answer(true, true));
      await signIn('staff-a');
      assert.deepEqual(await search(), [
        { personId: uma, displayName: 'Uma Outsider' },
      ]);
      const invited = await invite();
      assert.equal(invited.response.status, 200, JSON.stringify(invited.error));
    } finally {
      await api.close();
    }
  },
);
