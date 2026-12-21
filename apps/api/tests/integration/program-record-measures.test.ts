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
const PASSWORD = 'program-record-measures-test';

void test(
  "An organization reads one of its programs with Classes and measures, and how one of its courses is used; learners and attendance follow their permissions and other organizations' records stay hidden",
  { skip: !supported },
  async () => {
    assert.ok(adminUrl);
    const databaseName =
      'becomuna_test_program_record_' + randomBytes(6).toString('hex');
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
              accessCode: 'Program-Reads-2026!',
            },
          },
        );
        assert.equal(created.response.status, 201);
        assert.ok(created.data);
        return created.data;
      };
      /** The only person holding a role in an organization: its founder. */
      const founderOf = (organizationId: string) =>
        psql(
          database,
          `SELECT DISTINCT ra.person_id FROM role_assignments ra
           JOIN entity_refs er ON er.id=ra.scope_id
           WHERE er.organization_id='${organizationId}' AND er.kind='organization'`,
        );
      /** Grant a synthetic role with the given permissions in an organization. */
      const grant = (
        personId: string,
        organizationId: string,
        role: string,
        permissions: string[],
      ) =>
        psql(
          database,
          `SELECT becomuna_auth.ensure_role('${role}','${role}');
           ${permissions
             .map(
               (permission) =>
                 `SELECT becomuna_auth.ensure_role_permission(becomuna_auth.ensure_role('${role}','${role}'),'${permission}');`,
             )
             .join('\n')}
           INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
             SELECT gen_random_uuid(),'${personId}',r.id,er.id,now()-interval '1 day'
             FROM roles r, entity_refs er
             WHERE r.code='${role}' AND er.organization_id='${organizationId}'
               AND er.kind='organization';`,
        );

      // Two organizations, each with a founder.
      const harbor = await signUp('harbor@example.test', 'Harbor Site');
      const other = await signUp('other@example.test', 'Other Site');
      const harborOrg = harbor.site.organizationId;
      const operationId = harbor.site.operationId;
      const otherOrg = other.site.organizationId;
      const harborHeaders = { 'X-Becomuna-Organization': harborOrg };
      const harborFounder = founderOf(harborOrg);
      // The founder also authors curriculum for the organization.
      grant(harborFounder, harborOrg, 'test_curriculum_author', [
        'write_catalog',
      ]);
      credentials.replace(harbor.credential ?? '');

      /** Author, review and publish a one-unit course through the API. */
      const publishCourse = async (title: string, code: string) => {
        const draft = await client.POST('/api/v1/curriculum/drafts', {
          headers: harborHeaders,
          body: {
            operationId,
            title,
            code,
            revision: 1,
            units: [
              {
                title: title + ' foundations',
                lessons: [
                  {
                    title: 'First lesson',
                    activities: [
                      { title: 'Read', kind: 'reading' },
                      { title: 'Practise', kind: 'practice' },
                    ],
                  },
                  {
                    title: 'Second lesson',
                    activities: [{ title: 'Discuss', kind: 'discussion' }],
                  },
                ],
              },
              {
                title: title + ' project',
                lessons: [
                  {
                    title: 'Build',
                    activities: [{ title: 'Project', kind: 'project' }],
                  },
                ],
              },
            ],
            idempotencyKey: 'org-curriculum-' + code,
          },
        });
        assert.equal(draft.response.status, 200, JSON.stringify(draft.error));
        assert.ok(draft.data);
        const courseVersionId = draft.data.courseVersionId;
        const review = await client.POST('/api/v1/curriculum/reviews', {
          headers: harborHeaders,
          body: {
            operationId,
            courseVersionId,
            decision: 'approved',
            idempotencyKey: 'org-curriculum-review-' + code,
          },
        });
        assert.equal(review.response.status, 200);
        const published = await client.POST('/api/v1/curriculum/publications', {
          headers: harborHeaders,
          body: {
            operationId,
            courseVersionId,
            idempotencyKey: 'org-curriculum-publish-' + code,
          },
        });
        assert.equal(published.response.status, 200);
        return { courseId: draft.data.courseId, courseVersionId };
      };

      const workshop = await publishCourse(
        'Workshop curriculum',
        'AI-WORKSHOP',
      );
      const garden = await publishCourse('Garden basics', 'GARDEN-1');
      const robotics = await publishCourse('Robotics club', 'ROBO');

      // A second revision of the workshop course is still a draft.
      const revisionTwo = randomUUID();
      psql(
        database,
        `INSERT INTO course_versions(id,course_id,revision,title,state,created_at)
           VALUES ('${revisionTwo}','${workshop.courseId}',2,'Workshop curriculum','draft',now()+interval '1 minute');
         INSERT INTO course_units(id,course_version_id,title,position)
           VALUES ('${randomUUID()}','${revisionTwo}','Only unit',1);`,
      );

      // A class in the organization's own operation adopts the workshop.
      const authorizationId = randomUUID();
      psql(
        database,
        `INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state)
           VALUES ('${authorizationId}','${operationId}','${harborOrg}','institutional',now()-interval '1 day','approved')`,
      );
      const offering = await client.POST('/api/v1/offerings/publications', {
        headers: harborHeaders,
        body: {
          operationId,
          programTitle: 'Community workshops',
          offeringTitle: 'Workshop offering',
          description: 'Noncredit community delivery.',
          revision: 1,
          creditEligible: false,
          idempotencyKey: 'org-curriculum-offering',
        },
      });
      assert.equal(
        offering.response.status,
        200,
        JSON.stringify(offering.error),
      );
      const deployment = await client.POST('/api/v1/deployments', {
        headers: harborHeaders,
        body: {
          operationId,
          offeringVersionId: offering.data?.offeringVersionId ?? '',
          authorizationId,
          name: 'Workshop delivery',
          startsAt: new Date(Date.now() - 60_000).toISOString(),
          endsAt: new Date(Date.now() + 86_400_000).toISOString(),
          idempotencyKey: 'org-curriculum-deployment',
        },
      });
      assert.equal(
        deployment.response.status,
        200,
        JSON.stringify(deployment.error),
      );
      const placed = await client.POST('/api/v1/classes', {
        headers: harborHeaders,
        body: {
          deploymentId: deployment.data?.deploymentId ?? '',
          title: 'Tuesday workshop',
          deliveryMode: 'self_paced',
          capacity: 10,
          startsAt: null,
          endsAt: null,
          sessionCount: 0,
          idempotencyKey: 'org-curriculum-class',
        },
      });
      assert.equal(placed.response.status, 200, JSON.stringify(placed.error));
      const classId = placed.data?.classId ?? '';
      const adopted = await client.POST(
        '/api/v1/classes/{classId}/curriculum-adoptions',
        {
          params: { path: { classId } },
          headers: harborHeaders,
          body: {
            courseVersionId: workshop.courseVersionId,
            idempotencyKey: 'org-curriculum-adopt',
          },
        },
      );
      assert.equal(adopted.response.status, 200, JSON.stringify(adopted.error));

      const programId = psql(
        database,
        `SELECT id FROM programs WHERE title='Community workshops' AND publisher_id='${harborOrg}'`,
      );
      assert.ok(programId);
      const readProgram = (organizationId = harborOrg, id = programId) =>
        client.GET(
          '/api/v1/organizations/{organizationId}/programs/{programId}',
          {
            params: { path: { organizationId, programId: id } },
            headers: { 'X-Becomuna-Organization': organizationId },
          },
        );

      // The founder manages the organization: Classes, an empty roster and
      // measures, where a measure with no basis is null rather than zero.
      const program = await readProgram();
      assert.equal(program.response.status, 200, JSON.stringify(program.error));
      assert.equal(program.response.headers.get('cache-control'), 'no-store');
      assert.ok(program.data);
      assert.equal(program.data.title, 'Community workshops');
      assert.equal(
        program.data.latestVersion?.description,
        'Noncredit community delivery.',
      );
      assert.deepEqual(
        program.data.offerings.map((item) => [item.title, item.revision]),
        [['Workshop offering', 1]],
      );
      assert.deepEqual(
        program.data.classes.map((item) => [
          item.classId,
          item.title,
          item.deliveryMode,
          item.capacity,
          item.enrolled,
          item.completed,
        ]),
        [[classId, 'Tuesday workshop', 'self_paced', 10, 0, 0]],
      );
      assert.deepEqual(program.data.learners, []);
      assert.deepEqual(program.data.measures.seats, {
        enrolled: 0,
        capacity: 10,
      });
      assert.equal(program.data.measures.weeklyEnrollments.length, 8);
      assert.ok(
        program.data.measures.weeklyEnrollments.every(
          (week) => week.count === 0,
        ),
      );
      assert.equal(program.data.measures.completion, null);
      assert.equal(program.data.measures.attendance, null);

      // The course adopted by that Class: one Class, its version, no learners.
      const measures = await client.GET(
        '/api/v1/organizations/{organizationId}/curriculum/{courseId}/measures',
        {
          params: {
            path: { organizationId: harborOrg, courseId: workshop.courseId },
          },
          headers: harborHeaders,
        },
      );
      assert.equal(
        measures.response.status,
        200,
        JSON.stringify(measures.error),
      );
      assert.ok(measures.data);
      assert.equal(measures.data.classCount, 1);
      assert.equal(measures.data.learners, 0);
      assert.equal(measures.data.completion, null);
      assert.deepEqual(
        measures.data.adoptionsByVersion.map((item) => [
          item.revision,
          item.classes,
        ]),
        [[1, 1]],
      );
      const unused = await client.GET(
        '/api/v1/organizations/{organizationId}/curriculum/{courseId}/measures',
        {
          params: {
            path: { organizationId: harborOrg, courseId: garden.courseId },
          },
          headers: harborHeaders,
        },
      );
      assert.equal(unused.response.status, 200);
      assert.equal(unused.data?.classCount, 0);
      assert.deepEqual(unused.data?.adoptionsByVersion, []);
      void robotics;

      // Another organization's program is not found, nor is a stray id.
      const foreignProgram = randomUUID();
      psql(
        database,
        `INSERT INTO programs(id,publisher_id,title,status)
           VALUES ('${foreignProgram}','${otherOrg}','Elsewhere','active')`,
      );
      assert.equal(
        (await readProgram(harborOrg, foreignProgram)).response.status,
        404,
      );
      assert.equal(
        (await readProgram(harborOrg, randomUUID())).response.status,
        404,
      );

      // A catalog reader sees the program and its measures, but neither the
      // learners nor the attendance rate.
      grant(founderOf(otherOrg), harborOrg, 'test_catalog_reader', [
        'read_catalog',
      ]);
      credentials.replace(other.credential ?? '');
      const asReader = await readProgram();
      assert.equal(
        asReader.response.status,
        200,
        JSON.stringify(asReader.error),
      );
      assert.equal(asReader.data?.learners, null);
      assert.equal(asReader.data?.measures.attendance, null);
      assert.equal(asReader.data?.classes.length, 1);

      // Without a session there is no program.
      credentials.replace('');
      assert.equal((await readProgram()).response.status, 401);
    } finally {
      await app?.close();
      psql(admin, `DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
    }
  },
);
