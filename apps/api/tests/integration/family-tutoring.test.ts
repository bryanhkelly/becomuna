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
const PASSWORD = 'family-tutoring-test';

void test(
  'A school sells tutoring, a guardian gets it for a child, and a verified tutor holds a session',
  { skip: !supported },
  async () => {
    assert.ok(adminUrl);
    const databaseName =
      'becomuna_test_tutoring_' + randomBytes(6).toString('hex');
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

      /** A new person signs up and creates a site in a new organization. */
      const signUp = async (email: string, siteName: string) => {
        const sent = await client.POST('/api/v1/site-signups', {
          body: {
            email,
            givenName: 'Ada',
            familyName: 'Lovelace',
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
              accessCode: 'Curriculum-Reads-2026!',
            },
          },
        );
        assert.equal(created.response.status, 201);
        assert.ok(created.data);
        return created.data;
      };
      const admin1 = await signUp('admin@example.test', 'Message Site');
      const tutor = await signUp('tutor@example.test', 'Tutor Site');
      const learner = await signUp('learner@example.test', 'Learner Site');
      const guardian = await signUp('guardian@example.test', 'Guardian Site');
      const organizationId = admin1.site.organizationId;
      const headers = { 'X-Becomuna-Organization': organizationId };
      const path = { organizationId };
      const personOf = (id: string) =>
        psql(
          database,
          `SELECT DISTINCT ra.person_id FROM role_assignments ra
           WHERE becomuna_auth.organization_of_ref(ra.scope_id)='${id}'`,
        );
      const adminId = personOf(organizationId);
      const tutorId = personOf(tutor.site.organizationId);
      const learnerId = personOf(learner.site.organizationId);
      const guardianId = personOf(guardian.site.organizationId);
      const operationId = randomUUID();
      const [program, version, offering, offeringVersion, deployment] =
        Array.from({ length: 5 }, () => randomUUID());
      psql(
        database,
        `UPDATE organizations SET status='active';
         UPDATE sites SET status='active';
         -- The two families hold no role anywhere.
         UPDATE role_assignments SET revoked_at=now() WHERE person_id IN ('${learnerId}','${guardianId}');
         INSERT INTO currencies(id,code,minor_units) VALUES(gen_random_uuid(),'USD',2) ON CONFLICT DO NOTHING;
         INSERT INTO operations(id,operator_id,name,kind,status) VALUES('${operationId}','${organizationId}','School','school','active');
         INSERT INTO entity_refs(id,operation_id,kind) VALUES(gen_random_uuid(),'${operationId}','operation') ON CONFLICT DO NOTHING;
         SELECT becomuna_auth.ensure_role_permission(becomuna_auth.ensure_role('materials_seller','Seller'),code)
           FROM unnest(ARRAY['write_catalog','read_catalog','manage_organization','write_finance','read_finance','write_enrollment']) code;
         INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
           SELECT gen_random_uuid(),'${adminId}',becomuna_auth.ensure_role('materials_seller','Seller'),e.id,now()-interval '1 day'
           FROM entity_refs e WHERE e.organization_id='${organizationId}' AND e.kind='organization';
         INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
           SELECT gen_random_uuid(),'${tutorId}',becomuna_auth.ensure_role('teacher','Teacher'),e.id,now()-interval '1 day'
           FROM entity_refs e WHERE e.operation_id='${operationId}' AND e.kind='operation';
         INSERT INTO professional_qualifications(id,person_id,organization_id,kind,title,issuer,valid_from,state,recorded_by,verified_by,verified_at)
           VALUES(gen_random_uuid(),'${tutorId}','${organizationId}','certification','Teaching','State',now()-interval '1 day','verified','${adminId}','${adminId}',now());
         INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
           VALUES(gen_random_uuid(),'${guardianId}','${learnerId}','{"purchase":true}','${adminId}',now()-interval '1 day');
         INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date)
           VALUES(gen_random_uuid(),'${learnerId}','${operationId}','Lena',current_date-interval '10 years');
         INSERT INTO programs(id,publisher_id,title,status) VALUES('${program}','${organizationId}','Program','active');
         INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES('${version}','${program}',1,'Fixture','{}','published');
         INSERT INTO offerings(id,program_id,title,status) VALUES('${offering}','${program}','Offering','available');
         INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES('${offeringVersion}','${offering}','${version}',1,'{}','published');
         INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES('${deployment}','${operationId}','${offeringVersion}','Now','active');
         INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES(gen_random_uuid(),'${learnerId}','${deployment}','active',now()-interval '1 day');`,
      );
      const as = (session: { credential?: string | null }) =>
        credentials.replace(session.credential ?? '');

      // The school sells two sessions of 45 minutes.
      as(admin1);
      const publish = (key: string, sessionCount = 2) =>
        client.POST('/api/v1/organizations/{organizationId}/tutoring', {
          headers: { ...headers, 'Idempotency-Key': key },
          params: { path },
          body: {
            operationId,
            title: 'Fractions tutoring',
            description: 'One to one, online.',
            sessionCount,
            sessionMinutes: 45,
            amount: '0',
            currency: 'USD',
            idempotencyKey: key,
          },
        });
      const published = await publish('tutoring-pack');
      assert.equal(
        published.response.status,
        200,
        JSON.stringify(published.error),
      );
      const packageId = published.data?.packageId ?? '';
      assert.deepEqual((await publish('tutoring-pack')).data, published.data);
      assert.equal((await publish('tutoring-pack', 3)).response.status, 409);

      const shelf = async () => {
        const read = await client.GET('/api/v1/tutoring');
        assert.equal(read.response.status, 200, JSON.stringify(read.error));
        return read.data?.items ?? [];
      };
      const buy = (priceId: string, key: string, beneficiaryId?: string) =>
        client.POST('/api/v1/tutoring/{packageId}/purchases', {
          headers: { 'Idempotency-Key': key },
          params: { path: { packageId } },
          body: {
            priceId,
            ...(beneficiaryId ? { beneficiaryId } : {}),
            idempotencyKey: key,
          },
        });
      as(learner);
      const [seen] = await shelf();
      assert.ok(seen && !seen.canBuyForSelf);
      const alone = await buy(seen.priceId, 'bought-alone');
      assert.equal(alone.response.status, 422);
      assert.match(alone.error?.message ?? '', /guardian/);
      as(guardian);
      const [offered] = await shelf();
      assert.equal(offered?.children[0]?.personId, learnerId);
      const order = await buy(seen.priceId, 'for-lena-one', learnerId);
      assert.equal(order.response.status, 200, JSON.stringify(order.error));
      const orderId = order.data?.orderId ?? '';
      const given = await client.POST(
        '/api/v1/purchases/{orderId}/free-fulfillment',
        {
          headers: { 'Idempotency-Key': 'free:for-lena-one' },
          params: { path: { orderId } },
          body: { idempotencyKey: 'free:for-lena-one' },
        },
      );
      assert.equal(given.response.status, 200, JSON.stringify(given.error));
      const mine = async () => {
        const read = await client.GET('/api/v1/me/tutoring');
        assert.equal(read.response.status, 200, JSON.stringify(read.error));
        return read.data?.items ?? [];
      };
      const [bought] = await mine();
      assert.ok(bought?.forName);
      assert.equal(bought.tutorName, null);
      const { entitlementId } = bought;
      // The guardian finds the child by name, and nobody else's records.
      const find = async (query: string) => {
        const read = await client.GET('/api/v1/me/record-search', {
          params: { query: { query } },
        });
        assert.equal(read.response.status, 200, JSON.stringify(read.error));
        return (read.data?.items ?? []).map((item) => item.kind);
      };
      assert.deepEqual(await find(bought.forName), ['child']);
      assert.deepEqual(await find('zz'), []);
      const purchase = { params: { path: { entitlementId } } };

      // The school finds a tutor. A child's tutor also needs a clearance.
      const toArrange = () =>
        client.GET('/api/v1/operations/{operationId}/tutoring-purchases', {
          params: { path: { operationId } },
        });
      assert.equal((await toArrange()).response.status, 404);
      as(admin1);
      const waiting = await toArrange();
      assert.equal(waiting.response.status, 200, JSON.stringify(waiting.error));
      assert.equal(waiting.data?.items[0]?.entitlementId, entitlementId);
      const tutors = async () =>
        (
          await client.GET(
            '/api/v1/tutoring-purchases/{entitlementId}/tutors',
            purchase,
          )
        ).data?.items.map((item) => item.personId);
      const assign = () =>
        client.POST('/api/v1/tutoring-purchases/{entitlementId}/tutor', {
          headers: { 'Idempotency-Key': 'assign-tutor' },
          ...purchase,
          body: { tutorId, rate: '20', idempotencyKey: 'assign-tutor' },
        });
      assert.deepEqual(await tutors(), []);
      const uncleared = await assign();
      assert.equal(uncleared.response.status, 422);
      assert.match(uncleared.error?.message ?? '', /clearance/);
      psql(
        database,
        `INSERT INTO professional_qualifications(id,person_id,organization_id,kind,title,issuer,valid_from,state,recorded_by,verified_by,verified_at)
         VALUES(gen_random_uuid(),'${tutorId}','${organizationId}','clearance','Background check','State',now()-interval '1 day','verified','${adminId}','${adminId}',now())`,
      );
      assert.deepEqual(await tutors(), [tutorId]);
      const assigned = await assign();
      assert.equal(
        assigned.response.status,
        200,
        JSON.stringify(assigned.error),
      );
      assert.deepEqual((await assign()).data, assigned.data);

      // Two times; one is cancelled and can be planned again.
      const day = 86_400_000;
      const plan = (key: string, days: number) =>
        client.POST('/api/v1/tutoring-purchases/{entitlementId}/sessions', {
          headers: { 'Idempotency-Key': key },
          ...purchase,
          body: {
            startsAt: new Date(Date.now() + days * day).toISOString(),
            idempotencyKey: key,
          },
        });
      const first = await plan('first-session', 2);
      assert.equal(first.response.status, 200, JSON.stringify(first.error));
      assert.equal((await plan('same-time-again', 2)).response.status, 422);
      const second = await plan('second-session', 3);
      assert.equal(second.response.status, 200);
      assert.equal((await plan('third-session', 4)).response.status, 422);
      const on = (sessionId = '') => ({ params: { path: { sessionId } } });
      const cancelled = await client.POST(
        '/api/v1/tutoring-sessions/{sessionId}/cancellation',
        on(second.data?.sessionId),
      );
      assert.equal(cancelled.response.status, 200);
      assert.equal((await plan('third-session', 4)).response.status, 200);

      // It is on the calendars of the tutor, the child and the guardian.
      for (const person of [tutor, learner, guardian]) {
        as(person);
        const calendar = await client.GET('/api/v1/me/calendar', {
          params: {
            query: {
              startsAt: new Date().toISOString(),
              endsAt: new Date(Date.now() + 10 * day).toISOString(),
            },
          },
        });
        assert.equal(
          calendar.data?.items.filter(
            (item) =>
              item.title === 'Fractions tutoring' && item.state === 'scheduled',
          ).length,
          2,
          JSON.stringify(calendar.error),
        );
      }

      // The tutor says it was held; the school confirms it and what is owed.
      const sessionId = first.data?.sessionId ?? '';
      const held = () =>
        client.POST(
          '/api/v1/tutoring-sessions/{sessionId}/held',
          on(sessionId),
        );
      as(tutor);
      assert.equal((await held()).response.status, 422);
      psql(
        database,
        `UPDATE calendar_events SET starts_at=now()-interval '2 hours',ends_at=now()-interval '75 minutes'
         WHERE id=(SELECT event_id FROM tutoring_sessions WHERE id='${sessionId}')`,
      );
      as(learner);
      assert.equal((await held()).response.status, 404);
      as(tutor);
      const taught = await client.GET('/api/v1/me/tutoring-sessions');
      assert.equal(taught.data?.items.length, 2, JSON.stringify(taught.error));
      assert.equal((await held()).data?.state, 'held');
      as(admin1);
      assert.equal((await held()).data?.state, 'confirmed');
      assert.equal(
        psql(
          database,
          'SELECT count(*), sum(amount)::integer FROM professional_service_earnings',
        ),
        '1|20',
      );
      const sales = await client.GET(
        '/api/v1/organizations/{organizationId}/tutoring-sales',
        { headers, params: { path } },
      );
      assert.deepEqual(sales.data?.items, [
        { orderId, title: 'Fractions tutoring', sessionCount: 2, held: 1 },
      ]);
      as(guardian);
      const [after] = await mine();
      assert.deepEqual([after?.held, after?.planned], [1, 1]);
      assert.ok(after?.tutorName);

      // Leaving Discover stops new sales only.
      as(admin1);
      const withdrawn = await client.POST(
        '/api/v1/organizations/{organizationId}/tutoring/{packageId}/withdrawal',
        { headers, params: { path: { ...path, packageId } } },
      );
      assert.equal(withdrawn.response.status, 200);
      as(guardian);
      assert.deepEqual(await shelf(), []);
      assert.equal((await mine()).length, 1);
    } finally {
      await app?.close();
      psql(admin, `DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
    }
  },
);
