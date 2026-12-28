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
const PASSWORD = 'child-safety-test';

void test(
  'A guardian names who may collect a child, and lifting a custody hold takes two people',
  { skip: !supported },
  async () => {
    assert.ok(adminUrl);
    const databaseName =
      'becomuna_test_safety_' + randomBytes(6).toString('hex');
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
      const admin1 = await signUp('admin@example.test', 'Safety Site');
      const teacher = await signUp('teacher@example.test', 'Teacher Site');
      const learner = await signUp('learner@example.test', 'Learner Site');
      const guardian = await signUp('guardian@example.test', 'Guardian Site');
      const organizationId = admin1.site.organizationId;
      const headers = { 'X-Becomuna-Organization': organizationId };
      const personOf = (id: string) =>
        psql(
          database,
          `SELECT DISTINCT ra.person_id FROM role_assignments ra
           WHERE becomuna_auth.organization_of_ref(ra.scope_id)='${id}'`,
        );
      const teacherId = personOf(teacher.site.organizationId);
      const learnerId = personOf(learner.site.organizationId);
      const guardianId = personOf(guardian.site.organizationId);
      const [operation, program, version, offering, offeringVersion] =
        Array.from({ length: 5 }, () => randomUUID());
      const [deployment, classId, enrollment] = Array.from({ length: 3 }, () =>
        randomUUID(),
      );
      psql(
        database,
        `UPDATE organizations SET status='active';
         UPDATE sites SET status='active';
         -- The two hold no role besides the ones given here.
         UPDATE role_assignments SET revoked_at=now() WHERE person_id IN ('${teacherId}','${learnerId}','${guardianId}');
         INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
           VALUES(gen_random_uuid(),'${guardianId}','${learnerId}','{"custody":true}','${teacherId}',now()-interval '1 day');
         UPDATE persons SET given_name='Theo' WHERE id='${teacherId}';
         UPDATE persons SET given_name='Lena' WHERE id='${learnerId}';
         UPDATE persons SET given_name='Gwen' WHERE id='${guardianId}';
         INSERT INTO operations(id,operator_id,name,kind,status) VALUES('${operation}','${organizationId}','Safety','school','active');
         INSERT INTO entity_refs(id,operation_id,kind) VALUES(gen_random_uuid(),'${operation}','operation') ON CONFLICT DO NOTHING;
         INSERT INTO programs(id,publisher_id,title,status) VALUES('${program}','${organizationId}','Program','active');
         INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES('${version}','${program}',1,'Fixture','{}','published');
         INSERT INTO offerings(id,program_id,title,status) VALUES('${offering}','${program}','Offering','available');
         INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES('${offeringVersion}','${offering}','${version}',1,'{}','published');
         INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES('${deployment}','${operation}','${offeringVersion}','Now','active');
         INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity) VALUES('${classId}','${deployment}','Clay','active','onsite',10);
         INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES(gen_random_uuid(),'${classId}','${teacherId}','teacher',now()-interval '1 day');
         INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
           SELECT gen_random_uuid(),'${teacherId}',becomuna_auth.ensure_role('teacher','Teacher'),e.id,now()-interval '1 day'
           FROM entity_refs e WHERE e.operation_id='${operation}' AND e.kind='operation';
         SELECT becomuna_auth.ensure_role_permission(becomuna_auth.ensure_role('teacher','Teacher'),'read_learner');
         INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES('${enrollment}','${learnerId}','${deployment}','active',now()-interval '1 day');
         INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
           VALUES(gen_random_uuid(),'${classId}','${enrollment}','${learnerId}','active','noncredit',now()-interval '1 day','${deployment}','${operation}');`,
      );
      const as = (session: { credential?: string | null }) =>
        credentials.replace(session.credential ?? '');
      const collectors = () =>
        client.GET('/api/v1/me/pickup-collectors', {
          params: { query: { learnerId } },
        });
      const add = (body: {
        self: boolean;
        givenName?: string;
        familyName?: string;
        relationship?: string;
        validTo?: string;
        idempotencyKey: string;
      }) =>
        client.POST('/api/v1/me/pickup-collectors', {
          body: { learnerId, ...body },
        });
      const grandmother = {
        self: false,
        givenName: 'Rosa',
        familyName: 'Lopez',
        relationship: 'Grandmother',
      };
      const stop = (authorizationId: string) =>
        client.POST(
          '/api/v1/me/pickup-collectors/{authorizationId}/revocation',
          { params: { path: { authorizationId } } },
        );

      // Neither staff nor the child can say who collects the child.
      for (const session of [admin1, teacher, learner]) {
        as(session);
        assert.equal((await collectors()).response.status, 404);
        assert.equal(
          (await add({ ...grandmother, idempotencyKey: randomUUID() })).response
            .status,
          404,
        );
      }

      as(guardian);
      const none = await collectors();
      assert.equal(none.response.status, 200, JSON.stringify(none.error));
      assert.match(
        none.response.headers.get('cache-control') ?? '',
        /no-store/,
      );
      assert.deepEqual(none.data, {
        mayAuthorize: true,
        onHold: false,
        items: [],
      });
      const key = randomUUID();
      const added = await add({ ...grandmother, idempotencyKey: key });
      assert.equal(added.response.status, 200, JSON.stringify(added.error));
      assert.deepEqual(
        (await add({ ...grandmother, idempotencyKey: key })).data,
        added.data,
      );
      const again = await add({ ...grandmother, idempotencyKey: randomUUID() });
      assert.equal(again.response.status, 409);
      const ended = await add({
        ...grandmother,
        givenName: 'Ana',
        validTo: '2020-01-01T00:00:00Z',
        idempotencyKey: randomUUID(),
      });
      assert.equal(ended.response.status, 422);
      const own = await add({ self: true, idempotencyKey: randomUUID() });
      assert.equal(own.response.status, 200, JSON.stringify(own.error));
      const listed = async () =>
        (await collectors()).data?.items.map((item) => [
          item.givenName,
          item.relationship,
          item.isSelf,
        ]);
      assert.deepEqual(await listed(), [
        ['Gwen', 'Guardian', true],
        ['Rosa', 'Grandmother', false],
      ]);
      const authorizationId = added.data?.authorizationId ?? '';
      as(teacher);
      assert.equal((await stop(authorizationId)).response.status, 404);

      // Without the safeguarding permission nobody reads or lifts a hold.
      const operationId = operation ?? '';
      const holds = () =>
        client.GET('/api/v1/student-custody-holds', {
          headers,
          params: { query: { operationId } },
        });
      assert.notEqual((await holds()).response.status, 200);
      const administratorId =
        personOf(organizationId)
          .split('\n')
          .find((id) => id !== teacherId) ?? '';
      psql(
        database,
        `SELECT becomuna_auth.ensure_role_permission(role_id,'write_safeguarding') FROM role_assignments
           WHERE revoked_at IS NULL AND person_id IN ('${teacherId}','${administratorId}')`,
      );
      const recordHold = {
        operationId,
        personId: learnerId,
        reason: 'Court order pending',
        validFrom: '2026-01-01T00:00:00.000Z',
        idempotencyKey: randomUUID(),
      };
      const record = () =>
        client.POST('/api/v1/student-custody-holds', {
          headers,
          body: recordHold,
        });
      const recorded = await record();
      assert.equal(
        recorded.response.status,
        200,
        JSON.stringify(recorded.error),
      );
      const custodyHoldId = recorded.data?.custodyHoldId ?? '';
      const ask = (evidence: string, idempotencyKey: string) =>
        client.POST('/api/v1/student-custody-holds/{custodyHoldId}/releases', {
          headers,
          params: { path: { custodyHoldId } },
          body: { operationId, basis: 'court_order', evidence, idempotencyKey },
        });
      const decide = (releaseId: string, decision: 'approved' | 'declined') =>
        client.POST(
          '/api/v1/student-custody-holds/{custodyHoldId}/releases/{releaseId}/decision',
          {
            headers,
            params: { path: { custodyHoldId, releaseId } },
            body: { operationId, decision, note: 'I read the court order' },
          },
        );
      assert.equal((await ask('Too short', randomUUID())).response.status, 400);
      const askKey = randomUUID();
      const evidence = 'Order 12 seen on Monday';
      const asked = await ask(evidence, askKey);
      assert.equal(asked.response.status, 200, JSON.stringify(asked.error));
      assert.deepEqual((await ask(evidence, askKey)).data, asked.data);
      const releaseId = asked.data?.releaseId ?? '';
      assert.notEqual(
        (await decide(releaseId, 'approved')).response.status,
        200,
        'nobody approves their own request',
      );

      as(guardian);
      assert.equal((await collectors()).data?.onHold, true);
      assert.equal(
        (
          await add({
            ...grandmother,
            givenName: 'Ana',
            idempotencyKey: randomUUID(),
          })
        ).response.status,
        422,
      );
      assert.notEqual((await holds()).response.status, 200);
      assert.notEqual(
        (await decide(releaseId, 'approved')).response.status,
        200,
      );

      as(admin1);
      const open = await holds();
      assert.equal(open.response.status, 200, JSON.stringify(open.error));
      assert.deepEqual(
        open.data?.items.map((item) => [
          item.custodyHoldId,
          item.givenName,
          item.recordedByName,
          item.release?.evidence,
          item.release?.requestedByMe,
        ]),
        [[custodyHoldId, 'Lena', 'Theo Lovelace', evidence, false]],
      );
      const lifted = await decide(releaseId, 'approved');
      assert.equal(lifted.response.status, 200, JSON.stringify(lifted.error));
      assert.deepEqual(lifted.data, { releaseId, state: 'approved' });
      assert.equal((await decide(releaseId, 'declined')).response.status, 409);
      assert.deepEqual((await holds()).data?.items, []);
      as(teacher);
      assert.deepEqual((await record()).data, recorded.data);

      as(guardian);
      assert.equal((await collectors()).data?.onHold, false);
      const stopped = await stop(authorizationId);
      assert.equal(stopped.response.status, 200, JSON.stringify(stopped.error));
      assert.deepEqual((await stop(authorizationId)).data, stopped.data);
      assert.deepEqual(await listed(), [['Gwen', 'Guardian', true]]);

      // A report nobody took up reaches the team and, after a day, a manager
      // who is not on it. Reminder passes run as the communications worker.
      psql(
        database,
        `INSERT INTO safeguarding_reports(id,operation_id,reporter_id,mode,report,received_at)
           VALUES(gen_random_uuid(),'${operationId}','${administratorId}','identified',
             jsonb_build_object('subjectId','${learnerId}'),now()-interval '2 hours');`,
      );
      const raise = () =>
        psql(
          database,
          `SET ROLE becomuna_communications_worker;
           SELECT becomuna_auth.issue_safeguarding_overdue_notices(100)`,
        );
      assert.equal(raise(), '1');
      assert.equal(raise(), '0');
      as(teacher);
      const told = await client.GET('/api/v1/me/notifications', {
        params: { query: { limit: 50 } },
      });
      const notice = told.data?.items.find((item) => item.kind === 'safety');
      assert.deepEqual(
        [notice?.payload['source'], notice?.payload['stage']],
        ['safeguarding_report', 'overdue'],
      );
    } finally {
      await app?.close();
      psql(admin, `DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
    }
  },
);
