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
const PASSWORD = 'family-self-service-test';

void test(
  'a family signs up, adds a child without an account, applies, and the school confirms the guardian',
  { skip: !supported },
  async () => {
    assert.ok(adminUrl);
    const databaseName =
      'becomuna_test_family_start_' + randomBytes(6).toString('hex');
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

      const codeFor = async (challengeId: string) => {
        await settle();
        return mailbox.get(challengeId) ?? '';
      };
      const as = (session: { credential?: string | null } | undefined) =>
        credentials.replace(session?.credential ?? '');

      const createSite = async (email: string, siteName: string) => {
        const sent = await client.POST('/api/v1/site-signups', {
          body: {
            email,
            givenName: 'Rosa',
            familyName: 'Registrar',
            siteName,
            timezone: 'America/New_York',
            siteKind: 'physical',
          },
        });
        const challengeId = sent.data?.challengeId ?? '';
        const created = await client.POST(
          '/api/v1/site-signups/{challengeId}/completion',
          {
            params: { path: { challengeId } },
            body: {
              email,
              code: await codeFor(challengeId),
              accessCode: 'School-Access-2026!',
            },
          },
        );
        assert.equal(created.response.status, 201);
        assert.ok(created.data);
        return created.data;
      };
      const requestAccount = (email: string) =>
        client.POST('/api/v1/account-signups', {
          body: {
            email,
            givenName: 'Grace',
            familyName: 'Hopper',
            purpose: 'family',
          },
        });
      const completeAccount = (
        challengeId: string,
        email: string,
        code: string,
      ) =>
        client.POST('/api/v1/account-signups/{challengeId}/completion', {
          params: { path: { challengeId } },
          body: { email, code, accessCode: 'Family-Access-2026!' },
        });
      const createFamily = async (email: string) => {
        const challengeId =
          (await requestAccount(email)).data?.challengeId ?? '';
        const created = await completeAccount(
          challengeId,
          email,
          await codeFor(challengeId),
        );
        assert.equal(created.response.status, 201);
        assert.ok(created.data);
        return created.data;
      };

      const school = await createSite('school@example.test', 'Harbor School');
      const other = await createSite('other@example.test', 'Other School');
      credentials.replace('');

      // Nothing exists until the emailed code is redeemed, and a wrong code
      // is refused and counted.
      const email = 'Grace@Example.test';
      const sent = await requestAccount(email);
      assert.equal(sent.response.status, 202);
      const challengeId = sent.data?.challengeId ?? '';
      const code = await codeFor(challengeId);
      assert.match(code, /^[0-9]{8}$/);
      const wrong = code === '00000000' ? '00000001' : '00000000';
      assert.equal(
        (await completeAccount(challengeId, email, wrong)).response.status,
        401,
      );
      assert.equal(
        psql(database, 'SELECT failed_attempts FROM account_signups'),
        '1',
      );
      assert.equal(
        psql(database, "SELECT count(*) FROM persons WHERE given_name='Grace'"),
        '0',
      );
      const created = await completeAccount(challengeId, email, code);
      assert.equal(created.response.status, 201);
      const family = created.data;
      assert.ok(family);
      // A family account belongs to no organization.
      assert.equal(family.workspace.state, 'none');
      assert.deepEqual(family.workspace.roles, []);
      assert.deepEqual(family.workspace.capabilities, [
        'guardian_relationship',
      ]);
      assert.equal(
        (await completeAccount(challengeId, email, code)).response.status,
        401,
      );
      // An address with an account gets the same answer and no code.
      const before = mailbox.size;
      const again = await requestAccount(email);
      assert.equal(again.response.status, 202);
      await settle();
      assert.equal(mailbox.size, before);

      // The guardian adds a child. A retry returns the same child.
      as(family);
      const guardianId = family.personId;
      const birth = new Date();
      birth.setUTCFullYear(birth.getUTCFullYear() - 9);
      const child = {
        givenName: 'Lena',
        familyName: 'Hopper',
        birthDate: birth.toISOString().slice(0, 10),
        relationship: 'parent' as const,
      };
      const declarationId = randomUUID();
      const add = (id: string, body = child) =>
        client.PUT('/api/v1/me/children/{declarationId}', {
          params: { path: { declarationId: id } },
          body,
        });
      const added = await add(declarationId);
      assert.equal(added.response.status, 200, JSON.stringify(added.error));
      const childId = added.data?.personId ?? '';
      assert.deepEqual((await add(declarationId)).data, added.data);
      assert.equal(
        (await add(declarationId, { ...child, givenName: 'Lea' })).response
          .status,
        409,
      );
      // The same child twice, an adult and a birth date ahead are refused.
      assert.equal((await add(randomUUID())).response.status, 409);
      for (const birthDate of ['1990-01-01', '2999-01-01'])
        assert.equal(
          (await add(randomUUID(), { ...child, givenName: 'Ann', birthDate }))
            .response.status,
          422,
        );
      const authorities = async () =>
        (await client.GET('/api/v1/guardian-authorities')).data?.items ?? [];
      assert.deepEqual(
        (await authorities()).map((item) => [
          item.personId,
          item.scope,
          item.verifiedBy,
        ]),
        [[childId, { enrollment: true }, guardianId]],
      );

      // Another family that declares a child with the same details gets their
      // own record, not this one.
      credentials.replace('');
      const second = await createFamily('second@example.test');
      as(second);
      const theirs = await add(randomUUID());
      assert.equal(theirs.response.status, 200);
      assert.notEqual(theirs.data?.personId, childId);

      // A deployment that takes applications.
      const organizationId = school.site.organizationId;
      const operationId = school.site.operationId;
      const [program, version, offering, offeringVersion, deploymentId] =
        Array.from({ length: 5 }, () => randomUUID()) as [
          string,
          string,
          string,
          string,
          string,
        ];
      psql(
        database,
        `INSERT INTO programs(id,publisher_id,title,status) VALUES('${program}','${organizationId}','Program','active');
         INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES('${version}','${program}',1,'Fixture','{}','published');
         INSERT INTO offerings(id,program_id,title,status) VALUES('${offering}','${program}','Offering','available');
         INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES('${offeringVersion}','${offering}','${version}',1,'{}','published');
         INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES('${deploymentId}','${operationId}','${offeringVersion}','Grade 4','active');`,
      );
      const declarations = (organization: string) =>
        client.GET(
          '/api/v1/organizations/{organizationId}/guardian-declarations',
          { params: { path: { organizationId: organization } } },
        );
      const confirm = (
        organization: string,
        authorityId: string,
        scope: Record<string, boolean>,
      ) =>
        client.POST(
          '/api/v1/organizations/{organizationId}/guardian-declarations/{declarationId}/confirmation',
          {
            params: { path: { organizationId: organization, declarationId } },
            body: { authorityId, scope },
          },
        );
      const full = { enrollment: true, gradebook: true, health: true };

      // Before the family applies, the school sees and confirms nothing.
      as(school);
      assert.deepEqual((await declarations(organizationId)).data?.items, []);
      assert.equal(
        (await confirm(organizationId, randomUUID(), full)).response.status,
        404,
      );

      // Only the child's own guardian applies for them.
      const apply = () =>
        client.POST('/api/v1/applications', {
          body: {
            deploymentId,
            personId: childId,
            idempotencyKey: 'lena-grade-four',
          },
        });
      as(second);
      assert.notEqual((await apply()).response.status, 200);
      as(family);
      const applied = await apply();
      assert.equal(applied.response.status, 200, JSON.stringify(applied.error));
      assert.equal(
        psql(
          database,
          `SELECT birth_date FROM person_operation_profiles WHERE person_id='${childId}' AND operation_id='${operationId}'`,
        ),
        child.birthDate,
      );
      // The guardian cannot confirm themselves.
      assert.equal(
        (await confirm(organizationId, randomUUID(), full)).response.status,
        404,
      );

      as(other);
      assert.deepEqual(
        (await declarations(other.site.organizationId)).data?.items,
        [],
      );
      assert.deepEqual(
        (await declarations(organizationId)).data?.items ?? [],
        [],
      );
      for (const organization of [other.site.organizationId, organizationId])
        assert.equal(
          (await confirm(organization, randomUUID(), full)).response.status,
          404,
        );

      as(school);
      const waiting = (await declarations(organizationId)).data?.items ?? [];
      assert.equal(waiting.length, 1);
      assert.equal(waiting[0]?.declarationId, declarationId);
      assert.equal(waiting[0]?.guardianEmail, 'grace@example.test');
      assert.equal(waiting[0]?.birthDate, child.birthDate);
      assert.equal(waiting[0]?.canGrantAll, true);

      // A registrar who does not lead the site confirms everyday access, not
      // health or custody.
      credentials.replace('');
      const registrar = await createFamily('registrar@example.test');
      psql(
        database,
        `SELECT becomuna_auth.ensure_role_permission(becomuna_auth.ensure_role('fixture_registrar','Registrar'),'write_enrollment');
         INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
           SELECT gen_random_uuid(),'${registrar.personId}',becomuna_auth.ensure_role('fixture_registrar','Registrar'),e.id,now()-interval '1 day'
           FROM entity_refs e WHERE e.operation_id='${operationId}' AND e.kind='operation';`,
      );
      as(registrar);
      assert.equal(
        (await declarations(organizationId)).data?.items[0]?.canGrantAll,
        false,
      );
      const authorityId = randomUUID();
      assert.equal(
        (await confirm(organizationId, authorityId, full)).response.status,
        404,
      );
      // Enrollment is always part of what is confirmed.
      assert.equal(
        (await confirm(organizationId, authorityId, { gradebook: true }))
          .response.status,
        422,
      );
      const everyday = { enrollment: true, gradebook: true, attendance: true };
      const confirmed = await confirm(organizationId, authorityId, everyday);
      assert.equal(
        confirmed.response.status,
        200,
        JSON.stringify(confirmed.error),
      );
      assert.deepEqual(
        (await confirm(organizationId, authorityId, everyday)).data,
        confirmed.data,
      );
      assert.equal(
        (await confirm(organizationId, randomUUID(), everyday)).response.status,
        409,
      );
      assert.deepEqual((await declarations(organizationId)).data?.items, []);

      // One authority remains, the one the school confirmed.
      as(family);
      assert.deepEqual(
        (await authorities()).map((item) => [
          item.authorityId,
          item.scope,
          item.verifiedBy,
        ]),
        [[authorityId, everyday, registrar.personId]],
      );
      assert.equal((await add(declarationId)).data?.authorityId, authorityId);

      // Without an account nobody adds a child, and the app role reads
      // neither table directly.
      credentials.replace('');
      assert.equal((await add(randomUUID())).response.status, 401);
      for (const table of ['account_signups', 'guardian_declarations'])
        assert.throws(() =>
          psql(
            runtime,
            `BEGIN; SET LOCAL ROLE becomuna_app; SELECT count(*) FROM ${table}; COMMIT;`,
          ),
        );
    } finally {
      await app?.close();
      psql(admin, `DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
    }
  },
);
