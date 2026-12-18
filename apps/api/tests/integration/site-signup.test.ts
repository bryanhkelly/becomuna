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
const PASSWORD = 'site-signup-test';

void test(
  'anyone creates a site: email-verified sign-up, the signed-in path, retries and organization isolation',
  { skip: !supported },
  async () => {
    assert.ok(adminUrl);
    const databaseName =
      'becomuna_test_site_signup_' + randomBytes(6).toString('hex');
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
      const subjects: string[] = [];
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
                subjects.push(message.subject);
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
      // Codes are delivered without waiting on the provider; let them land.
      const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

      const founder = {
        email: 'Founder@Example.test',
        givenName: 'Ada',
        familyName: 'Lovelace',
        siteName: 'Analytical Learning Center',
        organizationName: 'Analytical Community Trust',
        timezone: 'America/Chicago',
        siteKind: 'physical' as 'physical' | 'virtual',
      };
      const request = (body: typeof founder) =>
        client.POST('/api/v1/site-signups', { body });

      // An unknown time zone is refused before anything is recorded.
      assert.equal(
        (await request({ ...founder, timezone: 'Mars/Olympus' })).response
          .status,
        422,
      );

      const sent = await request(founder);
      assert.equal(sent.response.status, 202);
      assert.deepEqual(Object.keys(sent.data ?? {}), ['challengeId']);
      const challengeId = sent.data?.challengeId ?? '';
      await settle();
      const code = mailbox.get(challengeId) ?? '';
      assert.match(code, /^[0-9]{8}$/);
      assert.equal(subjects.at(-1), 'Your code to create your Becomuna site');

      const complete = (body: {
        email: string;
        code: string;
        accessCode: string;
      }) =>
        client.POST('/api/v1/site-signups/{challengeId}/completion', {
          params: { path: { challengeId } },
          body,
        });
      const accessCode = 'Founder-Access-2026!';
      const wrong = code === '00000000' ? '00000001' : '00000000';
      assert.equal(
        (await complete({ email: founder.email, code: wrong, accessCode }))
          .response.status,
        401,
      );
      assert.equal(
        (
          await complete({
            email: founder.email,
            code,
            accessCode: ' too-short ',
          })
        ).response.status,
        400,
      );
      // Nothing exists until the code is redeemed.
      assert.equal(
        psql(
          database,
          "SELECT count(*) FROM sites WHERE name='Analytical Learning Center'",
        ),
        '0',
      );

      const created = await complete({
        email: founder.email,
        code,
        accessCode,
      });
      assert.equal(created.response.status, 201);
      const site = created.data?.site;
      assert.ok(site && created.data?.credential);
      assert.equal(created.data.workspace.organizationId, site.organizationId);
      assert.ok(
        created.data.workspace.capabilities.includes('manage_organization'),
      );
      assert.equal(created.data.givenName, 'Ada');

      // The code is single-use.
      assert.equal(
        (await complete({ email: founder.email, code, accessCode })).response
          .status,
        401,
      );

      credentials.replace(created.data.credential);
      const headers = { 'X-Becomuna-Organization': site.organizationId };
      const read = await client.GET(
        '/api/v1/organizations/{organizationId}/sites/{siteId}',
        {
          headers,
          params: {
            path: { organizationId: site.organizationId, siteId: site.siteId },
          },
        },
      );
      assert.equal(read.response.status, 200);
      assert.equal(read.data?.name, 'Analytical Learning Center');
      assert.equal(read.data?.operationId, site.operationId);
      assert.equal(read.data?.timezone, 'America/Chicago');
      assert.equal(read.data?.kind, 'physical');
      assert.equal(
        psql(
          database,
          `SELECT name FROM organizations WHERE id='${site.organizationId}'`,
        ),
        'Analytical Community Trust',
      );

      // Creating a site publishes nothing and opens nothing.
      assert.equal(
        psql(
          database,
          `SELECT (SELECT count(*) FROM programs) + (SELECT count(*) FROM classes)`,
        ),
        '0',
      );

      // The founder signs in again with their new private access code.
      credentials.replace('');
      const signedIn = await client.POST('/api/v1/auth/sessions', {
        body: { email: 'founder@example.test', accessCode },
      });
      assert.equal(signedIn.response.status, 201);
      credentials.replace(signedIn.data?.credential ?? '');

      // An email that already has an account gets the same answer and no code.
      const before = mailbox.size;
      const again = await request(founder);
      assert.equal(again.response.status, 202);
      await settle();
      assert.equal(mailbox.size, before);

      // Signed in, the founder creates a second site in a new organization.
      const own = {
        organizationId: randomUUID(),
        operationId: randomUUID(),
        siteId: randomUUID(),
        siteName: 'Evening Online Academy',
        timezone: 'UTC',
        siteKind: 'virtual' as 'physical' | 'virtual',
      };
      const createOwn = (body: typeof own) =>
        client.POST('/api/v1/me/sites', { body });
      const second = await createOwn(own);
      assert.equal(second.response.status, 201);
      assert.equal(second.data?.organizationName, 'Evening Online Academy');
      const retried = await createOwn(own);
      assert.equal(retried.response.status, 201);
      assert.deepEqual(retried.data, second.data);
      assert.equal(
        (await createOwn({ ...own, siteName: 'Another name' })).response.status,
        409,
      );
      assert.equal(
        (await createOwn({ ...own, siteKind: 'physical' })).response.status,
        409,
      );
      assert.equal(
        (
          await client.GET(
            '/api/v1/organizations/{organizationId}/sites/{siteId}',
            {
              headers: { 'X-Becomuna-Organization': own.organizationId },
              params: {
                path: {
                  organizationId: own.organizationId,
                  siteId: own.siteId,
                },
              },
            },
          )
        ).data?.kind,
        'virtual',
      );

      // A second founder administers only their own organization.
      credentials.replace('');
      const other = await request({
        ...founder,
        email: 'other.founder@example.test',
        siteName: 'Riverside Learning Hub',
        organizationName: 'Riverside Hub',
      });
      const otherId = other.data?.challengeId ?? '';
      await settle();
      const otherCreated = await client.POST(
        '/api/v1/site-signups/{challengeId}/completion',
        {
          params: { path: { challengeId: otherId } },
          body: {
            email: 'other.founder@example.test',
            code: mailbox.get(otherId) ?? '',
            accessCode: 'Other-Founder-2026!',
          },
        },
      );
      assert.equal(otherCreated.response.status, 201);
      credentials.replace(otherCreated.data?.credential ?? '');
      const crossed = await client.GET(
        '/api/v1/organizations/{organizationId}/sites/{siteId}',
        {
          headers,
          params: {
            path: { organizationId: site.organizationId, siteId: site.siteId },
          },
        },
      );
      assert.ok([403, 404].includes(crossed.response.status));

      // Anonymous callers cannot use the signed-in path.
      credentials.replace('');
      assert.equal(
        (await createOwn({ ...own, siteId: randomUUID() })).response.status,
        401,
      );
    } finally {
      await app?.close();
      psql(admin, `DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
    }
  },
);
