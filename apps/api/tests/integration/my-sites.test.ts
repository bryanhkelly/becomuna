import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  createBecomunaClient,
  credentialStore,
} from '../../../../packages/sdk/src/index.js';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';

const adminUrl = process.env['BECOMUNA_ADMIN_URL'];
const supported = Boolean(
  adminUrl &&
  process.env['BECOMUNA_DISPOSABLE'] === '1' &&
  ['localhost', '127.0.0.1', '[::1]'].includes(new URL(adminUrl).hostname),
);
const schema = fileURLToPath(
  new URL('../../../../packages/database/schema/schema.sql', import.meta.url),
);
const PASSWORD = 'my-sites-test';

void test(
  'A person lists the sites they manage across organizations, each with its operation and open launch',
  { skip: !supported },
  async () => {
    assert.ok(adminUrl);
    const databaseName =
      'becomuna_test_my_sites_' + randomBytes(6).toString('hex');
    const admin = new URL(adminUrl);
    admin.pathname = '/postgres';
    const database = new URL(admin);
    database.pathname = '/' + databaseName;
    const psql = (url: URL, sql: string) =>
      execFileSync(
        'psql',
        ['-v', 'ON_ERROR_STOP=1', '-X', '-qAt', '-d', url.toString()],
        { encoding: 'utf8', input: sql, stdio: ['pipe', 'pipe', 'pipe'] },
      ).trim();

    psql(admin, 'CREATE DATABASE ' + databaseName);
    let app: Awaited<ReturnType<typeof createApp>> | undefined;
    try {
      execFileSync(
        'psql',
        [
          '-v',
          'ON_ERROR_STOP=1',
          '-X',
          '-q',
          '-d',
          database.toString(),
          '-f',
          schema,
        ],
        { stdio: 'ignore' },
      );
      psql(
        database,
        `DO $$ BEGIN
           CREATE ROLE becomuna_api_runtime LOGIN PASSWORD '${PASSWORD}'
             NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
         EXCEPTION WHEN duplicate_object THEN
           ALTER ROLE becomuna_api_runtime PASSWORD '${PASSWORD}';
         END $$;
         GRANT becomuna_app TO becomuna_api_runtime;
         GRANT CONNECT ON DATABASE ${databaseName} TO becomuna_api_runtime;`,
      );
      const runtime = new URL(database);
      runtime.username = 'becomuna_api_runtime';
      runtime.password = PASSWORD;

      const mailbox = new Map<string, string>();
      app = await createApp(
        loadConfig({
          NODE_ENV: 'test',
          HOST: '127.0.0.1',
          PORT: '3000',
          LOG_LEVEL: 'fatal',
          DATABASE_URL: runtime.toString(),
          DATABASE_NAME: databaseName,
          DB_POOL_MAX: '2',
        }),
        {
          accountEmail: {
            from: 'access@example.test',
            key: randomUUID(),
            provider: {
              send(message) {
                const code = message.text.match(/\b[0-9]{8}\b/)?.[0];
                if (code) mailbox.set(message.deliveryId, code);
                return Promise.resolve({ state: 'accepted' });
              },
            },
          },
        },
      );
      await app.listen({ host: '127.0.0.1', port: 0 });
      const bound = app.server.address();
      assert.ok(bound && typeof bound !== 'string');
      const credentials = credentialStore();
      const client = createBecomunaClient({
        baseUrl: `http://127.0.0.1:${bound.port}`,
        accessToken: credentials.accessToken,
      });
      const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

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
        await settle();
        const created = await client.POST(
          '/api/v1/site-signups/{challengeId}/completion',
          {
            params: { path: { challengeId } },
            body: {
              email,
              code: mailbox.get(challengeId) ?? '',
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
      psql(
        database,
        `UPDATE launch_workflows SET state='completed' WHERE id='${launchId}'`,
      );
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
      await app?.close();
      psql(admin, `DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
    }
  },
);
