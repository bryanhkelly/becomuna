import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  accountMailbox,
  approveLaunch,
  platformOperator,
} from './support/builders.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

const DATABASE = 'becomuna_test_my_sites';

void test(
  'A person lists the sites they manage across organizations, each with its operation and open launch',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({
        database: DATABASE,
        app: mailbox.options,
        poolMax: 2,
      });
      const { client, credentials } = api;

      /** A new person signs up and creates a site, as /site/new does. */
      const signUp = async (email: string, siteName: string) => {
        const sent = await client.POST('/api/v1/site-signups', {
          body: {
            email,
            givenName: 'Grace',
            familyName: 'Hopper',
            siteName,
            timezone: 'America/New_York',
            siteKind: 'physical',
          },
        });
        assert.equal(sent.response.status, 202);
        const challengeId = sent.data?.challengeId ?? '';
        const created = await client.POST(
          '/api/v1/site-signups/{challengeId}/completion',
          {
            params: { path: { challengeId } },
            body: {
              email,
              code: await mailbox.codeFor(challengeId),
              accessCode: 'Setup-Details-2026!',
            },
          },
        );
        assert.equal(created.response.status, 201);
        assert.ok(created.data);
        return created.data;
      };

      const founder = await signUp('founder@example.test', 'Test 01');
      credentials.replace(founder.credential ?? '');
      const first = founder.site;
      const mySites = async () => {
        const read = await client.GET('/api/v1/me/sites');
        assert.equal(read.response.status, 200);
        assert.ok(read.data);
        return read.data.items;
      };

      // A new site is listed with its operation and no launch yet.
      assert.deepEqual(await mySites(), [
        {
          siteId: first.siteId,
          siteName: 'Test 01',
          status: 'active',
          organizationId: first.organizationId,
          organizationName: (await mySites())[0]?.organizationName ?? '',
          operationId: first.operationId,
          openLaunchId: null,
          launchCompleted: false,
        },
      ]);

      // Starting Launch Studio gives the site an open launch.
      const launched = await client.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches',
        {
          headers: { 'X-Becomuna-Organization': first.organizationId },
          params: { path: first },
          body: { idempotencyKey: 'my-sites-launch' },
        },
      );
      assert.equal(launched.response.status, 200);
      const launchId = launched.data?.id ?? '';
      assert.equal((await mySites())[0]?.openLaunchId, launchId);

      // A second site, in a new organization, is listed after the site whose
      // launch is open.
      const second = {
        organizationId: randomUUID(),
        operationId: randomUUID(),
        siteId: randomUUID(),
      };
      const created = await client.POST('/api/v1/me/sites', {
        headers: { 'Idempotency-Key': second.siteId },
        body: {
          ...second,
          siteName: 'Second Site',
          timezone: 'America/New_York',
          siteKind: 'virtual',
        },
      });
      assert.equal(created.response.status, 201);
      const both = await mySites();
      assert.deepEqual(
        both.map((item) => [item.siteName, item.openLaunchId]),
        [
          ['Test 01', launchId],
          ['Second Site', null],
        ],
      );
      assert.equal(both[1]?.organizationId, second.organizationId);

      // A finished launch is no longer open, and the never-launched site
      // now comes first.
      await approveLaunch(
        api,
        {
          ...first,
          credential: founder.credential ?? '',
          personId: founder.personId,
        },
        await platformOperator(api),
      );
      const finished = await client.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/completion',
        {
          headers: { 'X-Becomuna-Organization': first.organizationId },
          params: { path: { ...first, launchId } },
        },
      );
      assert.equal(finished.response.status, 200);
      assert.deepEqual(
        (await mySites()).map((item) => [
          item.siteName,
          item.openLaunchId,
          item.launchCompleted,
        ]),
        [
          ['Second Site', null, false],
          ['Test 01', null, true],
        ],
      );

      // Another person sees only their own site.
      const other = await signUp('other@example.test', 'Other Site');
      credentials.replace(other.credential ?? '');
      assert.deepEqual(
        (await mySites()).map((item) => item.siteName),
        ['Other Site'],
      );

      // Without a session there is no list.
      credentials.replace('');
      assert.equal((await client.GET('/api/v1/me/sites')).response.status, 401);
    } finally {
      await api?.close();
    }
  },
);
