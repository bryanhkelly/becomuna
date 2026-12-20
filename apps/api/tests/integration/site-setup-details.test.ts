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
const PASSWORD = 'site-setup-details-test';

void test(
  'Launch Studio and site settings save one set of site setup details: readback, revision, replay, conflicts and isolation',
  { skip: !supported },
  async () => {
    assert.ok(adminUrl);
    const databaseName =
      'becomuna_test_site_setup_' + randomBytes(6).toString('hex');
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

      const founder = await signUp(
        'founder@example.test',
        'Harbor Learning Center',
      );
      credentials.replace(founder.credential ?? '');
      const { organizationId, siteId } = founder.site;
      const headers = { 'X-Becomuna-Organization': organizationId };
      const path = { organizationId, siteId };
      const readProfile = async () => {
        const read = await client.GET(
          '/api/v1/organizations/{organizationId}/sites/{siteId}/profile',
          { headers, params: { path } },
        );
        assert.equal(read.response.status, 200);
        assert.ok(read.data);
        return read.data;
      };
      type Profile = Awaited<ReturnType<typeof readProfile>>;
      const expected = (profile: Profile) => ({
        siteId: profile.siteId,
        organizationId: profile.organizationId,
        profileRevision: profile.profileRevision,
        status: profile.status,
      });

      // A new site has no setup details yet.
      const initial = await readProfile();
      assert.deepEqual(initial.details, {
        description: null,
        communityServed: null,
        contactEmail: null,
        contactPhone: null,
        websiteUrl: null,
      });
      assert.equal(initial.address, null);
      assert.equal(initial.mailingAddress, null);
      assert.equal(initial.kind, 'physical');
      assert.equal(initial.delivery, 'in_person');

      type Address = {
        line1: string;
        line2?: string;
        city: string;
        region?: string;
        postalCode?: string;
        country: string;
      };
      const postBox: Address = {
        line1: 'PO Box 77',
        city: 'Oakland',
        postalCode: '94604',
        country: 'US',
      };
      const details: {
        delivery: 'in_person' | 'hybrid' | 'online';
        address: Address | null;
        mailingAddress: Address | null;
        description: string | null;
        communityServed: string | null;
        contactEmail: string | null;
        contactPhone: string | null;
        websiteUrl: string | null;
      } = {
        delivery: 'in_person',
        mailingAddress: null,
        address: {
          line1: '12 Harbor Street',
          city: 'Oakland',
          region: 'CA',
          postalCode: '94607',
          country: 'US',
        },
        description: '  An after-school learning center for the harbor.  ',
        communityServed: 'Families in West Oakland',
        contactEmail: ' Hello@Harbor.example ',
        contactPhone: '+1 (510) 555-0100',
        websiteUrl: 'https://harbor.example/learn',
      };
      const save = (id: string, body: Partial<typeof details>, base: Profile) =>
        client.POST(
          '/api/v1/organizations/{organizationId}/sites/{siteId}/setup-details',
          {
            headers,
            params: { path },
            body: {
              ...details,
              ...body,
              id,
              expected: expected(base),
            },
          },
        );

      const commandId = randomUUID();
      const saved = await save(commandId, {}, initial);
      assert.equal(saved.response.status, 200);
      assert.deepEqual(saved.data?.details, {
        description: 'An after-school learning center for the harbor.',
        communityServed: 'Families in West Oakland',
        contactEmail: 'hello@harbor.example',
        contactPhone: '+1 (510) 555-0100',
        websiteUrl: 'https://harbor.example/learn',
      });
      assert.deepEqual(saved.data?.address, details.address);
      assert.notEqual(saved.data?.profileRevision, initial.profileRevision);
      assert.deepEqual(await readProfile(), saved.data);

      // A retry of the same command returns the same profile.
      const replayed = await save(commandId, {}, initial);
      assert.equal(replayed.response.status, 200);
      assert.deepEqual(replayed.data, saved.data);
      // The same id with different values is a conflict.
      assert.equal(
        (await save(commandId, { communityServed: 'Someone else' }, initial))
          .response.status,
        409,
      );

      // Site settings' name and time zone form checks the same revision, so a
      // form read before the details were saved cannot overwrite them.
      const staleName = await client.POST(
        '/api/v1/organizations/{organizationId}/sites/{siteId}/profile',
        {
          headers,
          params: { path },
          body: {
            id: randomUUID(),
            expected: {
              ...expected(initial),
              name: initial.name,
              timezone: initial.timezone,
            },
            name: 'Harbor Center',
            timezone: initial.timezone,
          },
        },
      );
      assert.equal(staleName.response.status, 409);
      // A details form read before the last save is refused too.
      assert.equal(
        (await save(randomUUID(), { description: null }, initial)).response
          .status,
        409,
      );

      // Values the site cannot hold are refused and nothing changes.
      const current = await readProfile();
      assert.equal(
        (await save(randomUUID(), { contactEmail: 'not an email' }, current))
          .response.status,
        422,
      );
      assert.equal(
        (
          await save(
            randomUUID(),
            { websiteUrl: 'http://harbor.example' },
            current,
          )
        ).response.status,
        422,
      );
      assert.equal(
        (
          await save(
            randomUUID(),
            {
              address: {
                line1: '12 Harbor Street',
                city: 'Oakland',
                country: 'us',
              },
            },
            current,
          )
        ).response.status,
        400,
      );
      assert.deepEqual(await readProfile(), current);

      // A site teaching in person needs its physical address; an online site
      // needs a mailing address.
      assert.equal(
        (await save(randomUUID(), { address: null }, current)).response.status,
        422,
      );
      assert.equal(
        (
          await save(
            randomUUID(),
            { delivery: 'hybrid', address: null },
            current,
          )
        ).response.status,
        422,
      );
      assert.equal(
        (await save(randomUUID(), { delivery: 'online' }, current)).response
          .status,
        422,
      );
      assert.deepEqual(await readProfile(), current);

      // Hybrid is an in-person site that also teaches online, with mail sent
      // to its own mailing address.
      const hybrid = await save(
        randomUUID(),
        { delivery: 'hybrid', mailingAddress: postBox },
        current,
      );
      assert.equal(hybrid.response.status, 200);
      assert.ok(hybrid.data);
      assert.equal(hybrid.data.delivery, 'hybrid');
      assert.equal(hybrid.data.kind, 'physical');
      assert.deepEqual(hybrid.data.mailingAddress, postBox);
      const afterHybrid = hybrid.data;

      // An active classroom keeps the site in person until it is retired.
      const space = await client.POST(
        '/api/v1/organizations/{organizationId}/spaces',
        {
          headers,
          params: { path: { organizationId } },
          body: { id: randomUUID(), siteId, name: 'Room 1', kind: 'classroom' },
        },
      );
      assert.equal(space.response.status, 201);
      assert.equal(
        (
          await save(
            randomUUID(),
            { delivery: 'online', mailingAddress: postBox },
            afterHybrid,
          )
        ).response.status,
        422,
      );
      psql(
        database,
        `UPDATE spaces SET status='retired' WHERE site_id='${siteId}'`,
      );

      // Moving online clears nothing else and the site reads back online.
      // The physical address stays as an office that is not a learning
      // location.
      const online = await save(
        randomUUID(),
        { delivery: 'online', mailingAddress: postBox, contactPhone: null },
        afterHybrid,
      );
      assert.equal(online.response.status, 200);
      assert.ok(online.data);
      const onlineProfile = online.data;
      assert.equal(onlineProfile.kind, 'virtual');
      assert.equal(onlineProfile.delivery, 'online');
      assert.deepEqual(onlineProfile.address, details.address);
      assert.deepEqual(onlineProfile.mailingAddress, postBox);
      assert.equal(online.data?.details.contactPhone, null);
      assert.equal(
        online.data?.details.communityServed,
        'Families in West Oakland',
      );
      const site = await client.GET(
        '/api/v1/organizations/{organizationId}/sites/{siteId}',
        { headers, params: { path } },
      );
      assert.equal(site.data?.kind, 'virtual');

      // Each save is audited with the prior values.
      assert.equal(
        psql(
          database,
          `SELECT count(*) FROM audit_events
            WHERE object_id='${siteId}' AND action='site.setup_details.updated'`,
        ),
        '3',
      );
      assert.equal(
        psql(
          database,
          `SELECT details->>'priorDelivery' FROM audit_events
            WHERE object_id='${siteId}' AND action='site.setup_details.updated'
            ORDER BY occurred_at DESC LIMIT 1`,
        ),
        'hybrid',
      );

      // The application role cannot touch the table directly.
      assert.throws(() =>
        psql(
          runtime,
          'SET ROLE becomuna_app; SELECT count(*) FROM site_setup_details',
        ),
      );

      // Another founder cannot read or change this site.
      credentials.replace('');
      const other = await signUp('other@example.test', 'Riverside Hub');
      credentials.replace(other.credential ?? '');
      const crossedRead = await client.GET(
        '/api/v1/organizations/{organizationId}/sites/{siteId}/profile',
        { headers, params: { path } },
      );
      assert.ok([403, 404].includes(crossedRead.response.status));
      const crossedWrite = await save(
        randomUUID(),
        { description: 'Taken over' },
        onlineProfile,
      );
      assert.ok([403, 404].includes(crossedWrite.response.status));

      // Anonymous callers are refused.
      credentials.replace('');
      assert.equal(
        (await save(randomUUID(), {}, onlineProfile)).response.status,
        401,
      );
    } finally {
      await app?.close();
      psql(admin, `DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
    }
  },
);
