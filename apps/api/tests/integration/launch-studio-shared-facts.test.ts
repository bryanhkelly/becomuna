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
const PASSWORD = 'launch-shared-facts-test';

void test(
  'Launch Studio shares one set of site facts between the assistant brief and the site, with setup progress, the go-live check and the mode preference',
  { skip: !supported },
  async () => {
    assert.ok(adminUrl);
    const databaseName =
      'becomuna_test_launch_facts_' + randomBytes(6).toString('hex');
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
      const { organizationId, operationId, siteId } = founder.site;
      const headers = { 'X-Becomuna-Organization': organizationId };
      const sitePath = { organizationId, siteId };
      const readProfile = async () => {
        const read = await client.GET(
          '/api/v1/organizations/{organizationId}/sites/{siteId}/profile',
          { headers, params: { path: sitePath } },
        );
        assert.equal(read.response.status, 200);
        assert.ok(read.data);
        return read.data;
      };

      // Launch Studio opens with forms until the person chooses otherwise.
      const mode = await client.GET('/api/v1/me/launch-studio-mode');
      assert.equal(mode.response.status, 200);
      assert.deepEqual(mode.data, { mode: 'forms' });
      const chosen = await client.PUT('/api/v1/me/launch-studio-mode', {
        body: { mode: 'assistant' },
      });
      assert.deepEqual(chosen.data, { mode: 'assistant' });
      assert.deepEqual(
        (await client.GET('/api/v1/me/launch-studio-mode')).data,
        { mode: 'assistant' },
      );
      const badMode = await client.PUT('/api/v1/me/launch-studio-mode', {
        body: { mode: 'chat' as 'forms' },
      });
      assert.equal(badMode.response.status, 400);

      const initial = await readProfile();
      assert.equal(initial.inPersonSpaces, 0);

      const created = await client.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches',
        {
          headers,
          params: { path: { organizationId, operationId, siteId } },
          body: { idempotencyKey: 'shared-facts-launch' },
        },
      );
      assert.equal(created.response.status, 200);
      const launchId = created.data?.id ?? '';
      const path = { organizationId, operationId, siteId, launchId };
      const launchPath =
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}' as const;
      const opened = await client.POST(`${launchPath}/workspace`, {
        headers,
        params: { path },
      });
      assert.equal(opened.response.status, 200);

      // A new site is not ready to open without a description and a contact.
      assert.ok(
        opened.data?.readiness.operate.blockers.includes(
          'site_details_incomplete',
        ),
      );
      const overview = await client.GET(`${launchPath}/overview`, {
        headers,
        params: { path },
      });
      assert.equal(overview.response.status, 200);
      assert.ok(overview.data?.blockers.includes('site_details_incomplete'));
      const progress = async () => {
        const read = await client.GET(`${launchPath}/setup-progress`, {
          headers,
          params: { path },
        });
        assert.equal(read.response.status, 200);
        assert.ok(read.data);
        return read.data;
      };
      assert.deepEqual(await progress(), {
        websites: 0,
        publishedWebsites: 0,
        invitationsSent: 0,
        invitationsAccepted: 0,
        programs: 0,
        classes: 0,
        siteDetails: { missing: ['description', 'contact', 'address'] },
      });

      // The assistant's brief shows the site's own facts.
      const stream = async (workstream: 'site_identity' | 'delivery') => {
        const read = await client.GET(
          `${launchPath}/workstreams/{workstream}`,
          { headers, params: { path: { ...path, workstream } } },
        );
        assert.equal(read.response.status, 200);
        assert.ok(read.data);
        return read.data;
      };
      const identity = await stream('site_identity');
      assert.deepEqual(identity.fields['site.name'], {
        state: 'known',
        value: 'Harbor Learning Center',
        basis: 'user_confirmed',
      });
      assert.equal(
        (await stream('delivery')).fields['delivery.mode']?.value,
        'physical',
      );

      // An answer a person confirms in the brief is saved to the site. A
      // value the site cannot hold stays in the brief only.
      const known = (value: string) => ({
        state: 'known' as const,
        value,
        basis: 'user_confirmed' as const,
      });
      const revised = await client.POST(
        `${launchPath}/workstreams/{workstream}/brief-revisions`,
        {
          headers,
          params: { path: { ...path, workstream: 'site_identity' } },
          body: {
            changes: {
              set: {
                'site.description': known('  An evening academy.  '),
                'contact.email': known('Hello@Harbor.Example'),
                'contact.phone': known('call us!'),
              },
              clear: [],
            },
            expectedRevision: identity.revision,
            idempotencyKey: 'brief-site-facts',
          },
        },
      );
      assert.equal(revised.response.status, 200);
      const afterBrief = await readProfile();
      assert.equal(afterBrief.details.description, 'An evening academy.');
      assert.equal(afterBrief.details.contactEmail, 'hello@harbor.example');
      assert.equal(afterBrief.details.contactPhone, null);
      assert.notEqual(afterBrief.profileRevision, initial.profileRevision);
      assert.equal(
        (await stream('site_identity')).fields['contact.phone']?.value,
        'call us!',
      );

      // An accepted proposal is saved the same way.
      const proposed = await client.POST(
        `${launchPath}/workstreams/{workstream}/proposals`,
        {
          headers,
          params: { path: { ...path, workstream: 'site_identity' } },
          body: {
            changes: {
              set: { 'community.served': known('Harbor families') },
              clear: [],
            },
            baseBriefRevision: revised.data?.briefRevision ?? 0,
            idempotencyKey: 'proposal-community',
          },
        },
      );
      assert.equal(proposed.response.status, 200);
      const decided = await client.POST(
        `${launchPath}/workstreams/{workstream}/proposals/{proposalId}/decision`,
        {
          headers,
          params: {
            path: {
              ...path,
              workstream: 'site_identity',
              proposalId: proposed.data?.id ?? '',
            },
          },
          body: {
            decision: 'applied',
            expectedRevision: (await stream('site_identity')).revision,
          },
        },
      );
      assert.equal(decided.response.status, 200);
      assert.equal(
        (await readProfile()).details.communityServed,
        'Harbor families',
      );

      // The site still needs the address it teaches at.
      assert.deepEqual((await progress()).siteDetails, {
        missing: ['address'],
      });
      const blockers = async () =>
        (
          await client.GET(`${launchPath}/workspace`, {
            headers,
            params: { path },
          })
        ).data?.readiness.operate.blockers ?? [];
      assert.ok((await blockers()).includes('site_details_incomplete'));

      // A form save shows in the assistant's brief.
      const current = await readProfile();
      const formSave = await client.POST(
        '/api/v1/organizations/{organizationId}/sites/{siteId}/setup-details',
        {
          headers,
          params: { path: sitePath },
          body: {
            id: randomUUID(),
            expected: {
              siteId,
              organizationId,
              profileRevision: current.profileRevision,
              status: current.status,
            },
            delivery: 'in_person',
            address: {
              line1: '12 Harbor Street',
              city: 'Oakland',
              country: 'US',
            },
            mailingAddress: null,
            description: 'An evening academy for working adults.',
            communityServed: 'Harbor families',
            contactEmail: 'hello@harbor.example',
            contactPhone: null,
            websiteUrl: null,
          },
        },
      );
      assert.equal(formSave.response.status, 200);
      assert.equal(
        (await stream('site_identity')).fields['site.description']?.value,
        'An evening academy for working adults.',
      );

      // The details are complete, so the site may open on that account.
      assert.deepEqual((await progress()).siteDetails, { missing: [] });
      assert.ok(!(await blockers()).includes('site_details_incomplete'));

      // Delivery chosen in the brief is saved to the site: "both" is hybrid.
      const chooseDelivery = async (mode: string) => {
        const delivery = await stream('delivery');
        const saved = await client.POST(
          `${launchPath}/workstreams/{workstream}/brief-revisions`,
          {
            headers,
            params: { path: { ...path, workstream: 'delivery' } },
            body: {
              changes: { set: { 'delivery.mode': known(mode) }, clear: [] },
              expectedRevision: delivery.revision,
              idempotencyKey: `brief-delivery-${mode}`,
            },
          },
        );
        assert.equal(saved.response.status, 200);
        return readProfile();
      };
      const hybrid = await chooseDelivery('both');
      assert.equal(hybrid.delivery, 'hybrid');
      assert.equal(hybrid.kind, 'physical');
      assert.equal(
        (await stream('delivery')).fields['delivery.mode']?.value,
        'both',
      );

      // Online keeps the site's address, and the site then needs a mailing
      // address before it opens.
      const online = await chooseDelivery('digital');
      assert.equal(online.delivery, 'online');
      assert.equal(online.kind, 'virtual');
      assert.equal(online.address?.['line1'], '12 Harbor Street');
      assert.deepEqual((await progress()).siteDetails, {
        missing: ['mailing_address'],
      });

      // Each brief save is audited with the values it replaced.
      const audits = psql(
        database,
        `SELECT count(*) FROM audit_events
         WHERE object_id='${siteId}' AND action='site.setup_details.updated'
           AND details->>'source'='launch_brief'`,
      );
      assert.equal(audits, '4');
    } finally {
      await app?.close();
      psql(admin, `DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
    }
  },
);
