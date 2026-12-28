import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { accountMailbox } from './support/builders.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

const DATABASE = 'becomuna_test_site_signup';

void test(
  'anyone creates a site: email-verified sign-up, the signed-in path, retries and organization isolation',
  disposableRun,
  async () => {
    let api: DisposableApi | undefined;
    try {
      const mailbox = accountMailbox();
      const subjects: string[] = [];
      const email = mailbox.options.accountEmail;
      assert.ok(email);
      api = await startDisposableApi({
        database: DATABASE,
        poolMax: 2,
        app: {
          accountEmail: {
            ...email,
            provider: {
              send(message) {
                subjects.push(message.subject);
                return email.provider.send(message);
              },
            },
          },
        },
      });
      const { client, credentials } = api;
      const psql = api.database.read;
      // Codes are delivered without waiting on the provider; let them land.
      const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
      // The foundation seed holds its own catalog; nothing may be added to it.
      const catalog = () =>
        psql(
          `SELECT (SELECT count(*) FROM programs) + (SELECT count(*) FROM classes)`,
        );
      const seededCatalog = catalog();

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
      const code = mailbox.codes.get(challengeId) ?? '';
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
          `SELECT name FROM organizations WHERE id='${site.organizationId}'`,
        ),
        'Analytical Community Trust',
      );

      // Creating a site publishes nothing and opens nothing.
      assert.equal(catalog(), seededCatalog);

      // The founder signs in again with their new private access code.
      credentials.replace('');
      const signedIn = await client.POST('/api/v1/auth/sessions', {
        body: { email: 'founder@example.test', accessCode },
      });
      assert.equal(signedIn.response.status, 201);
      credentials.replace(signedIn.data?.credential ?? '');

      // An email that already has an account gets the same answer and no code.
      const before = mailbox.codes.size;
      const again = await request(founder);
      assert.equal(again.response.status, 202);
      await settle();
      assert.equal(mailbox.codes.size, before);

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
            code: mailbox.codes.get(otherId) ?? '',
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
      await api?.close();
    }
  },
);
