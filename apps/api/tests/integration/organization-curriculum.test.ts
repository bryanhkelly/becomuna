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
const PASSWORD = 'organization-curriculum-test';

void test(
  "An organization lists its own curriculum and opens a course with its versions, units and class adoptions; other organizations' courses stay hidden",
  { skip: !supported },
  async () => {
    assert.ok(adminUrl);
    const databaseName =
      'becomuna_test_org_curriculum_' + randomBytes(6).toString('hex');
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

      // Another organization publishes a course of its own.
      const foreignCourse = randomUUID();
      psql(
        database,
        `INSERT INTO courses(id,publisher_id,title,code)
           VALUES ('${foreignCourse}','${otherOrg}','Workshop elsewhere','AI-WORKSHOP');
         INSERT INTO course_versions(id,course_id,revision,title,state)
           VALUES ('${randomUUID()}','${foreignCourse}',1,'Workshop elsewhere','draft');`,
      );

      const list = async (
        query: { limit?: number; cursor?: string; search?: string } = {},
        organizationId = harborOrg,
      ) =>
        client.GET('/api/v1/organizations/{organizationId}/curriculum', {
          params: { path: { organizationId }, query },
          headers: { 'X-Becomuna-Organization': organizationId },
        });

      // The administrator lists the organization's courses, the most
      // recently changed first, and only those.
      const all = await list();
      assert.equal(all.response.status, 200, JSON.stringify(all.error));
      assert.equal(all.response.headers.get('cache-control'), 'no-store');
      assert.ok(all.data);
      assert.deepEqual(
        all.data.items.map((item) => item.code),
        ['AI-WORKSHOP', 'ROBO', 'GARDEN-1'],
      );
      assert.equal(all.data.nextCursor, null);
      const workshopCard = all.data.items[0];
      assert.ok(workshopCard);
      assert.deepEqual(
        { ...workshopCard, updatedAt: undefined },
        {
          courseId: workshop.courseId,
          title: 'Workshop curriculum',
          code: 'AI-WORKSHOP',
          latestVersionId: revisionTwo,
          latestRevision: 2,
          latestState: 'draft',
          publishedVersionId: workshop.courseVersionId,
          publishedRevision: 1,
          versionCount: 2,
          unitCount: 1,
          updatedAt: undefined,
        },
      );
      assert.ok(!Number.isNaN(Date.parse(workshopCard.updatedAt)));
      const roboticsCard = all.data.items[1];
      assert.equal(roboticsCard?.courseId, robotics.courseId);
      assert.equal(roboticsCard?.latestState, 'published');
      assert.equal(roboticsCard?.publishedVersionId, robotics.courseVersionId);
      assert.equal(roboticsCard?.unitCount, 2);
      assert.equal(roboticsCard?.versionCount, 1);

      // Search matches the title or the code, ignoring case.
      const byTitle = await list({ search: '  garden ' });
      assert.deepEqual(
        byTitle.data?.items.map((item) => item.courseId),
        [garden.courseId],
      );
      const byCode = await list({ search: 'robo' });
      assert.deepEqual(
        byCode.data?.items.map((item) => item.courseId),
        [robotics.courseId],
      );
      assert.deepEqual((await list({ search: 'nothing' })).data?.items, []);

      // Pages follow the same order.
      const first = await list({ limit: 2 });
      assert.equal(first.response.status, 200);
      assert.deepEqual(
        first.data?.items.map((item) => item.code),
        ['AI-WORKSHOP', 'ROBO'],
      );
      assert.ok(first.data?.nextCursor);
      const second = await list({ limit: 2, cursor: first.data.nextCursor });
      assert.equal(second.response.status, 200);
      assert.deepEqual(
        second.data?.items.map((item) => item.code),
        ['GARDEN-1'],
      );
      assert.equal(second.data?.nextCursor, null);

      // The detail of the workshop course.
      const detail = await client.GET(
        '/api/v1/organizations/{organizationId}/curriculum/{courseId}',
        {
          params: {
            path: { organizationId: harborOrg, courseId: workshop.courseId },
          },
          headers: harborHeaders,
        },
      );
      assert.equal(detail.response.status, 200, JSON.stringify(detail.error));
      assert.equal(detail.response.headers.get('cache-control'), 'no-store');
      assert.ok(detail.data);
      assert.equal(detail.data.courseId, workshop.courseId);
      assert.equal(detail.data.title, 'Workshop curriculum');
      assert.equal(detail.data.code, 'AI-WORKSHOP');
      assert.equal(detail.data.publisherId, harborOrg);
      assert.ok(detail.data.publisherName.length > 0);
      assert.deepEqual(
        detail.data.versions.map((version) => [
          version.courseVersionId,
          version.revision,
          version.state,
          version.reviewDecision,
          version.publishedAt === null,
        ]),
        [
          [revisionTwo, 2, 'draft', null, true],
          [workshop.courseVersionId, 1, 'published', 'approved', false],
        ],
      );
      // Units of the latest version, in order.
      assert.deepEqual(
        detail.data.units.map((unit) => [
          unit.title,
          unit.position,
          unit.lessonCount,
          unit.activityCount,
        ]),
        [['Only unit', 1, 0, 0]],
      );
      assert.deepEqual(detail.data.adoptions, [
        {
          classId,
          className: 'Tuesday workshop',
          courseVersionId: workshop.courseVersionId,
          revision: 1,
        },
      ]);
      const gardenDetail = await client.GET(
        '/api/v1/organizations/{organizationId}/curriculum/{courseId}',
        {
          params: {
            path: { organizationId: harborOrg, courseId: garden.courseId },
          },
          headers: harborHeaders,
        },
      );
      assert.deepEqual(
        gardenDetail.data?.units.map((unit) => [
          unit.title,
          unit.position,
          unit.lessonCount,
          unit.activityCount,
        ]),
        [
          ['Garden basics foundations', 1, 2, 3],
          ['Garden basics project', 2, 1, 1],
        ],
      );
      assert.deepEqual(gardenDetail.data?.adoptions, []);

      // Another organization's course is not found, through either
      // organization's path, and another organization's list is not found.
      for (const organizationId of [harborOrg, otherOrg]) {
        const hidden = await client.GET(
          '/api/v1/organizations/{organizationId}/curriculum/{courseId}',
          {
            params: { path: { organizationId, courseId: foreignCourse } },
            headers: { 'X-Becomuna-Organization': organizationId },
          },
        );
        assert.equal(hidden.response.status, 404);
      }
      assert.equal((await list({}, otherOrg)).response.status, 404);
      // A page key that is not one of the organization's courses is refused.
      const foreignCursor = Buffer.from(foreignCourse).toString('base64url');
      const strayPage = await list({ cursor: foreignCursor });
      assert.equal(strayPage.response.status, 400);

      // A member of the organization without curriculum library authority
      // is refused.
      grant(founderOf(otherOrg), harborOrg, 'test_member', ['read_directory']);
      credentials.replace(other.credential ?? '');
      const refused = await client.GET(
        '/api/v1/organizations/{organizationId}/curriculum',
        {
          params: { path: { organizationId: harborOrg } },
          headers: { 'X-Becomuna-Organization': harborOrg },
        },
      );
      assert.equal(refused.response.status, 404);
      const refusedDetail = await client.GET(
        '/api/v1/organizations/{organizationId}/curriculum/{courseId}',
        {
          params: {
            path: { organizationId: harborOrg, courseId: workshop.courseId },
          },
          headers: { 'X-Becomuna-Organization': harborOrg },
        },
      );
      assert.equal(refusedDetail.response.status, 404);

      // Without a session there is no list.
      credentials.replace('');
      assert.equal((await list()).response.status, 401);
    } finally {
      await app?.close();
      psql(admin, `DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
    }
  },
);
