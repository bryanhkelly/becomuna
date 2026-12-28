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
  'an adult creates an account, joins programs at unrelated organizations and sees each site',
  { skip: !supported },
  async () => {
    assert.ok(adminUrl);
    const databaseName =
      'becomuna_test_joining_' + randomBytes(6).toString('hex');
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
      const request = (email: string, purpose: 'personal' | 'family') =>
        client.POST('/api/v1/account-signups', {
          body: { email, givenName: 'Paul', familyName: 'Learner', purpose },
        });
      const createAccount = async (
        email: string,
        purpose: 'personal' | 'family',
      ) => {
        credentials.replace('');
        const challengeId = (await request(email, purpose)).data?.challengeId;
        assert.ok(challengeId);
        const created = await client.POST(
          '/api/v1/account-signups/{challengeId}/completion',
          {
            params: { path: { challengeId } },
            body: {
              email,
              code: await codeFor(challengeId),
              accessCode: 'Learner-Access-2026!',
            },
          },
        );
        assert.equal(created.response.status, 201);
        assert.ok(created.data);
        return created.data;
      };

      const north = await createSite('north@example.test', 'North Church');
      credentials.replace('');
      const south = await createSite('south@example.test', 'South Church');

      // An adult learner's account carries no role, and is not a family.
      const learner = await createAccount('paul@example.test', 'personal');
      assert.deepEqual(learner.workspace.roles, []);
      assert.deepEqual(learner.workspace.capabilities, []);
      assert.deepEqual(learner.organizations, []);
      const parent = await createAccount('parent@example.test', 'family');
      assert.deepEqual(parent.workspace.capabilities, [
        'guardian_relationship',
      ]);

      // Each church delivers its own class at one of its two sites.
      const offer = (site: { organizationId: string; operationId: string }) => {
        const [program, version, offering, offeringVersion, deployment] =
          Array.from({ length: 5 }, () => randomUUID());
        const [classId, delivers, elsewhere] = Array.from({ length: 3 }, () =>
          randomUUID(),
        ) as [string, string, string];
        psql(
          database,
          `INSERT INTO programs(id,publisher_id,title,status) VALUES('${program}','${site.organizationId}','Program','active');
           INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES('${version}','${program}',1,'Fixture','{}','published');
           INSERT INTO program_version_settings(program_version_id,organization_id,audience,adult_bands,min_age,created_by,updated_by)
             SELECT '${version}','${site.organizationId}','adults','{adult_early,adult_core,adult_older,adult_senior}',18,p.id,p.id FROM persons p LIMIT 1;
           INSERT INTO offerings(id,program_id,title,status) VALUES('${offering}','${program}','Offering','available');
           INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES('${offeringVersion}','${offering}','${version}',1,'{}','published');
           INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES('${deployment}','${site.operationId}','${offeringVersion}','Evening','active');
           INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at) VALUES('${classId}','${deployment}','Evening class','active','onsite',now()-interval '1 day',now()+interval '30 days');
           INSERT INTO registration_windows(id,deployment_id,class_id,opens_at,audience,eligibility,state) VALUES(gen_random_uuid(),'${deployment}','${classId}',now()-interval '1 day','open','{}','open');
           INSERT INTO sites(id,owner_id,name,kind,status,timezone) VALUES
             ('${delivers}','${site.organizationId}','Fellowship hall','physical','active','America/New_York'),
             ('${elsewhere}','${site.organizationId}','Annex','physical','active','America/New_York');
           INSERT INTO operation_sites(id,operation_id,site_id,valid_from)
             SELECT gen_random_uuid(),'${site.operationId}',s.id,now()-interval '1 day' FROM sites s WHERE s.id IN ('${delivers}','${elsewhere}');
           INSERT INTO deployment_sites(id,deployment_id,site_id) VALUES(gen_random_uuid(),'${deployment}','${delivers}');`,
        );
        return { deploymentId: String(deployment), classId, delivers };
      };
      const northClass = offer(north.site);
      const southClass = offer(south.site);

      const join = (classId: string, personId: string, organization?: string) =>
        client.POST('/api/v1/class-enrollments', {
          ...(organization
            ? { headers: { 'X-Becomuna-Organization': organization } }
            : {}),
          body: {
            personId,
            classId,
            creditMode: 'noncredit',
            idempotencyKey: `join-${classId}`,
          },
        });
      const mySites = async () =>
        (await client.GET('/api/v1/me/related-sites')).data?.items.map(
          (item) => [item.siteId, item.relationship],
        ) ?? [];

      as(learner);
      assert.deepEqual(await mySites(), []);
      assert.equal(
        (
          await client.GET('/api/v1/deployments/{deploymentId}', {
            params: { path: { deploymentId: southClass.deploymentId } },
          })
        ).response.status,
        200,
      );
      // Programs check ages. An adult gives their birth date once, for both.
      const required = async (classId: string) =>
        (
          await client.GET(
            '/api/v1/classes/{classId}/my-birth-date-requirement',
            { params: { path: { classId } } },
          )
        ).data?.required;
      const giveBirthDate = async (birthDate: string) =>
        (await client.PUT('/api/v1/me/birth-date', { body: { birthDate } }))
          .response.status;
      const heldBySchools = () =>
        psql(
          database,
          `SELECT count(*) FROM person_operation_profiles WHERE person_id='${learner.personId}' AND birth_date='1970-05-01'`,
        );
      assert.equal(await required(northClass.classId), true);
      assert.equal(
        (await join(northClass.classId, learner.personId)).response.status,
        422,
      );
      const minor = new Date();
      minor.setUTCFullYear(minor.getUTCFullYear() - 17);
      assert.equal(await giveBirthDate(minor.toISOString().slice(0, 10)), 422);
      assert.equal(await giveBirthDate('1970-05-02'), 200);
      assert.equal(await giveBirthDate('1970-05-01'), 200);
      assert.equal(await required(northClass.classId), false);
      assert.equal(heldBySchools(), '0');
      for (const { classId } of [northClass, southClass]) {
        const joined = await join(classId, learner.personId);
        assert.equal(joined.response.status, 200, JSON.stringify(joined.error));
      }
      assert.equal(heldBySchools(), '2');
      // Enrolled without a role, they are offered the learner pages.
      const session = await client.GET('/api/v1/auth/sessions/current');
      assert.deepEqual(session.data?.workspace.capabilities, ['read_learner']);
      assert.deepEqual(session.data?.workspace.roles, []);
      // A school holds it now, so the school corrects its own record.
      assert.equal(await giveBirthDate('1970-05-02'), 409);
      assert.equal(await giveBirthDate('1970-05-01'), 200);
      const both = await mySites();
      assert.deepEqual(
        new Map(both as [string, string][]),
        new Map([
          [northClass.delivers, 'current'],
          [southClass.delivers, 'current'],
        ]),
      );

      // Following is separate from taking part, and ends on its own.
      const follow = (favorite: boolean) =>
        client.POST('/api/v1/me/favorite-sites/{siteId}', {
          params: { path: { siteId: southClass.delivers } },
          body: { favorite },
        });
      assert.equal((await follow(true)).response.status, 200);
      assert.equal((await follow(false)).response.status, 200);
      assert.deepEqual(await mySites(), both);

      // A completed program stays as a past site.
      psql(
        database,
        `UPDATE enrollments SET state='completed' WHERE person_id='${learner.personId}' AND deployment_id='${northClass.deploymentId}'`,
      );
      assert.deepEqual(
        new Map((await mySites()) as [string, string][]),
        new Map([
          [northClass.delivers, 'past'],
          [southClass.delivers, 'current'],
        ]),
      );

      // Neither church reads the other's enrollment.
      const roster = async (reader: typeof north, organizationId: string) => {
        as(reader);
        const read = await client.GET(
          '/api/v1/organizations/{organizationId}/class-enrollments',
          {
            headers: { 'X-Becomuna-Organization': reader.site.organizationId },
            params: { path: { organizationId } },
          },
        );
        return read.data?.items.map((item) => item.classId) ?? [];
      };
      for (const site of [north.site, south.site])
        psql(
          database,
          `SELECT becomuna_auth.ensure_role_permission(becomuna_auth.ensure_role('fixture_registrar','Registrar'),'write_enrollment');
           INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
             SELECT gen_random_uuid(),'${site === north.site ? north.personId : south.personId}',becomuna_auth.ensure_role('fixture_registrar','Registrar'),e.id,now()-interval '1 day'
             FROM entity_refs e WHERE e.operation_id='${site.operationId}' AND e.kind='operation';`,
        );
      const { organizationId: northId } = north.site;
      const { organizationId: southId } = south.site;
      assert.deepEqual(await roster(north, northId), [northClass.classId]);
      assert.deepEqual(await roster(south, southId), [southClass.classId]);
      assert.deepEqual(await roster(north, southId), []);
      assert.deepEqual(await roster(south, northId), []);

      // A leader of one church joins the other's class for themself, with
      // their own workspace selected, and joins nobody else.
      as(north);
      assert.equal(
        (
          await join(
            southClass.classId,
            learner.personId,
            north.site.organizationId,
          )
        ).response.status === 200,
        false,
      );
      assert.equal(await giveBirthDate('1980-01-01'), 200);
      const leader = await join(
        southClass.classId,
        north.personId,
        north.site.organizationId,
      );
      assert.equal(leader.response.status, 200, JSON.stringify(leader.error));
    } finally {
      await app?.close();
      psql(admin, `DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
    }
  },
);
