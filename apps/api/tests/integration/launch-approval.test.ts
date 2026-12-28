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
const PASSWORD = 'launch-approval-test';

void test(
  'A site asks for launch approval and only a platform administrator approves it',
  { skip: !supported },
  async () => {
    assert.ok(adminUrl);
    const databaseName =
      'becomuna_test_launch_approval_' + randomBytes(6).toString('hex');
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
      const reviewer = await signUp('reviewer@example.test', 'Platform');
      const other = await signUp('other@example.test', 'Other Site');
      const site = founder.site;
      const as = (credential: string | undefined) =>
        credentials.replace(credential ?? '');
      const scoped = { 'X-Becomuna-Organization': site.organizationId };
      const approvalPath =
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launch-approval' as const;
      const read = async () => {
        const result = await client.GET(approvalPath, {
          headers: scoped,
          params: { path: site },
        });
        return result;
      };
      const ask = (key: string) =>
        client.POST(`${approvalPath}/requests`, {
          headers: scoped,
          params: { path: site },
          body: { idempotencyKey: key },
        });
      const decide = (
        applicationId: string,
        decision: 'approved' | 'denied',
        note: string | null,
        key: string,
      ) =>
        client.POST(
          '/api/v1/platform/launch-approvals/{applicationId}/decision',
          {
            params: { path: { applicationId } },
            body: { decision, note, idempotencyKey: key },
          },
        );
      const queue = (state: 'pending' | 'approved' | 'declined' | 'all') =>
        client.GET('/api/v1/platform/launch-approvals', {
          params: { query: { state } },
        });

      // The reviewer is a platform operator in their own organization.
      psql(
        database,
        `INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
         SELECT gen_random_uuid(),'${reviewer.personId}',r.id,e.id,now()-interval '1 minute'
         FROM roles r, entity_refs e
         WHERE r.code='platform_operator' AND e.kind='organization'
           AND e.organization_id='${reviewer.site.organizationId}'`,
      );

      // Nothing asked yet; the founder reads it, another tenant cannot.
      as(founder.credential);
      const initial = await read();
      assert.equal(initial.response.status, 200);
      assert.equal(initial.data?.state, 'not_requested');
      as(other.credential);
      // Refused access reads as not found, never as forbidden.
      assert.equal((await read()).response.status, 404);
      assert.ok([403, 404].includes((await ask('other-ask')).response.status));
      assert.equal((await queue('pending')).response.status, 404);

      // The founder asks; asking again returns the same open request.
      as(founder.credential);
      const asked = await ask('first-ask');
      assert.equal(asked.response.status, 200);
      assert.equal(asked.data?.state, 'pending');
      assert.equal(asked.data?.requestedBy, 'Grace Hopper');
      const applicationId = asked.data?.applicationId ?? '';
      assert.equal(
        (await ask('second-ask')).data?.applicationId,
        applicationId,
      );

      // The founder cannot approve their own site, nor see the queue.
      assert.equal(
        (await decide(applicationId, 'approved', null, 'self-approval'))
          .response.status,
        404,
      );
      assert.equal((await queue('pending')).response.status, 404);

      // The reviewer sees it waiting, must explain a decline, then declines.
      as(reviewer.credential);
      const pending = await queue('pending');
      assert.equal(pending.response.status, 200);
      assert.deepEqual(
        pending.data?.items.map((item) => [item.siteName, item.state]),
        [['Test 01', 'pending']],
      );
      assert.equal(
        (await decide(applicationId, 'denied', '  ', 'decline-blank')).response
          .status,
        422,
      );
      const declined = await decide(
        applicationId,
        'denied',
        'Add a mailing address first.',
        'decline-launch',
      );
      assert.equal(declined.response.status, 200);
      assert.equal(declined.data?.state, 'declined');
      // The same decision replays; deciding again is refused.
      assert.equal(
        (
          await decide(
            applicationId,
            'denied',
            'Add a mailing address first.',
            'decline-launch',
          )
        ).data?.state,
        'declined',
      );
      assert.equal(
        (await decide(applicationId, 'approved', null, 'late-decision'))
          .response.status,
        422,
      );

      // The founder reads the note and asks again; the reviewer approves.
      as(founder.credential);
      const seen = await read();
      assert.equal(seen.data?.state, 'declined');
      assert.equal(seen.data?.note, 'Add a mailing address first.');
      const again = await ask('ask-again');
      assert.equal(again.data?.state, 'pending');
      const secondId = again.data?.applicationId ?? '';
      assert.notEqual(secondId, applicationId);
      as(reviewer.credential);
      const approved = await decide(
        secondId,
        'approved',
        null,
        'approve-launch',
      );
      assert.equal(approved.response.status, 200);
      assert.equal(approved.data?.state, 'approved');
      assert.equal(approved.data?.decidedBy, 'Grace Hopper');
      assert.equal(approved.data?.authorization?.state, 'approved');
      assert.equal(
        psql(
          database,
          `SELECT kind||':'||state||':'||(issuer_id='${reviewer.site.organizationId}')
           FROM operating_authorizations WHERE operation_id='${site.operationId}'`,
        ),
        'institutional:approved:true',
      );
      assert.deepEqual((await queue('pending')).data?.items, []);
      assert.deepEqual(
        (await queue('approved')).data?.items.map((item) => item.siteId),
        [site.siteId],
      );

      // The founder sees the approval; asking again changes nothing.
      as(founder.credential);
      assert.equal((await read()).data?.state, 'approved');
      assert.equal((await ask('after-approval')).data?.applicationId, secondId);

      // The reviewer reads the site's documents, then ends the approval with a reason.
      const documents = (id: string) =>
        client.GET(
          '/api/v1/platform/launch-approvals/{applicationId}/documents',
          { params: { path: { applicationId: id } } },
        );
      const withdraw = (reason: string, key: string) =>
        client.POST(
          '/api/v1/platform/launch-approvals/{applicationId}/withdrawal',
          {
            params: { path: { applicationId: secondId } },
            body: { reason, idempotencyKey: key },
          },
        );
      assert.equal((await documents(secondId)).response.status, 404);
      assert.equal(
        (await withdraw('No', 'launch-approval-self')).response.status,
        404,
      );
      as(reviewer.credential);
      const papers = await documents(secondId);
      assert.equal(papers.response.status, 200);
      assert.deepEqual(papers.data?.documents, []);
      assert.ok(papers.data?.missing.length);
      const ended = await withdraw(
        'The fire inspection failed.',
        'launch-approval-withdraw',
      );
      assert.equal(ended.response.status, 200);
      assert.equal(ended.data?.state, 'withdrawn');
      assert.equal(ended.data?.inForce, false);
      assert.equal(
        (await withdraw('Again', 'launch-approval-again')).response.status,
        422,
      );

      // The founder reads why, asks again, and is approved until a day.
      as(founder.credential);
      assert.equal((await read()).data?.note, 'The fire inspection failed.');
      const third = await ask('after-withdrawal');
      assert.equal(third.data?.state, 'pending');
      as(reviewer.credential);
      const until = (days: number) =>
        new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
      const approveUntil = (validUntil: string, key: string) =>
        client.POST(
          '/api/v1/platform/launch-approvals/{applicationId}/decision',
          {
            params: {
              path: { applicationId: third.data?.applicationId ?? '' },
            },
            body: {
              decision: 'approved',
              note: null,
              validUntil,
              idempotencyKey: key,
            },
          },
        );
      assert.equal(
        (await approveUntil(until(-2), 'launch-approval-past')).response.status,
        422,
      );
      const dated = await approveUntil(until(10), 'launch-approval-dated');
      assert.equal(dated.data?.state, 'approved');
      assert.equal(dated.data?.endsSoon, true);
      assert.ok(dated.data?.authorization?.validTo);

      // It ends soon, so the founder can ask again while it stays in force.
      as(founder.credential);
      const renewal = await ask('launch-approval-renewal');
      assert.equal(renewal.data?.state, 'pending');
      assert.equal(renewal.data?.inForce, true);

      // Without a session there is nothing.
      as('');
      assert.equal((await queue('all')).response.status, 401);
    } finally {
      await app?.close();
      psql(admin, `DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
    }
  },
);
