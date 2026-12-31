import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accountMailbox,
  approveLaunch,
  foundSite,
  giveOrganizationRole,
  offerProgram,
  openClass,
} from './support/builders.js';
import {
  curriculumAuthor,
  curriculumStore,
  exampleFiles,
  examplePlan,
} from './support/curriculum-package.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

const DATABASE = 'becomuna_test_org_curriculum';

void test(
  "An organization lists its own curriculum and opens a course with its versions, units and class adoptions; other organizations' courses stay hidden",
  disposableRun,
  async () => {
    const store = curriculumStore();
    let api: DisposableApi | undefined;
    try {
      const mailbox = accountMailbox();
      api = await startDisposableApi({
        database: DATABASE,
        poolMax: 2,
        app: { ...store.options, ...mailbox.options },
      });
      const { client, credentials } = api;
      store.start();

      // Two organizations, each with a founder who also authors curriculum.
      const harbor = await foundSite(api, mailbox, {
        email: 'harbor@example.test',
        siteName: 'Harbor Site',
      });
      const other = await foundSite(api, mailbox, {
        email: 'other@example.test',
        siteName: 'Other Site',
      });
      for (const founder of [other, harbor]) {
        await giveOrganizationRole(api, {
          organizationId: founder.organizationId,
          roleCode: 'registrar',
          administrator: founder,
          person: founder,
        });
      }
      // A platform operator lets the first one run programs. The product has
      // no operation that appoints one, so that role is written directly.
      const platform = await foundSite(api, mailbox, {
        email: 'platform@example.test',
        siteName: 'Platform',
      });
      api.database.admin(
        `INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
         SELECT gen_random_uuid(),'${platform.personId}',r.id,e.id,now()-interval '1 minute'
         FROM roles r, entity_refs e
         WHERE r.code='platform_operator' AND e.kind='organization'
           AND e.organization_id='${platform.organizationId}'`,
      );
      await approveLaunch(api, harbor, platform);
      const harborOrg = harbor.organizationId;
      const operationId = harbor.operationId;
      const otherOrg = other.organizationId;
      const harborHeaders = { 'X-Becomuna-Organization': harborOrg };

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

      const garden = await publishCourse('Garden basics', 'GARDEN-1');
      const robotics = await publishCourse('Robotics club', 'ROBO');

      // The example package: its first revision is published and used by a
      // class; its second, taught in two units, is still a draft.
      const author = curriculumAuthor(api, store, harbor);
      const plan = examplePlan();
      const imported = await author.importPlan(await author.uploadJson(plan));
      assert.ok(imported.data, JSON.stringify(imported.error));
      await author.loadFiles(imported.data.importId, 'files', exampleFiles());
      const workshop = await author.release(imported.data.importId);
      const { deploymentId } = await offerProgram(api, {
        operationId,
        title: 'Community workshops',
        key: 'org-curriculum',
      });
      const { classId } = await openClass(api, {
        deploymentId,
        title: 'Tuesday workshop',
        key: 'org-curriculum',
      });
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
      const revised = await author.importPlan(
        await author.uploadJson({
          ...plan,
          revision: 2,
          modules: plan.lessons.map((lesson, index) => ({
            key: `unit-${index + 1}`,
            title: lesson.title,
            lessonKeys: [lesson.key],
          })),
          courses: plan.courses.map((course) => ({
            ...course,
            moduleKeys: ['unit-1', 'unit-2'],
          })),
        }),
      );
      assert.ok(revised.data, JSON.stringify(revised.error));
      const revisionTwo =
        (await author.view(revised.data.importId)).courses[0]
          ?.courseVersionId ?? '';
      const workshopCode = `CP-${workshop.courseId}`;

      // Another organization drafts a course of its own, with a used code.
      credentials.replace(other.credential);
      const foreignDraft = await client.POST('/api/v1/curriculum/drafts', {
        headers: { 'X-Becomuna-Organization': otherOrg },
        body: {
          operationId: other.operationId,
          title: 'Garden elsewhere',
          code: 'GARDEN-1',
          revision: 1,
          units: [
            {
              title: 'Only unit',
              lessons: [
                {
                  title: 'Only lesson',
                  activities: [{ title: 'Read', kind: 'reading' }],
                },
              ],
            },
          ],
          idempotencyKey: 'org-curriculum-elsewhere',
        },
      });
      assert.ok(foreignDraft.data, JSON.stringify(foreignDraft.error));
      const foreignCourse = foreignDraft.data.courseId;
      credentials.replace(harbor.credential);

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
        [workshopCode, 'ROBO', 'GARDEN-1'],
      );
      assert.equal(all.data.nextCursor, null);
      const workshopCard = all.data.items[0];
      assert.ok(workshopCard);
      assert.deepEqual(
        { ...workshopCard, updatedAt: undefined },
        {
          courseId: workshop.courseId,
          title: 'Example: Air quality basics',
          code: workshopCode,
          latestVersionId: revisionTwo,
          latestRevision: 2,
          latestState: 'draft',
          publishedVersionId: workshop.courseVersionId,
          publishedRevision: 1,
          versionCount: 2,
          unitCount: 2,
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
        [workshopCode, 'ROBO'],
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
      assert.equal(detail.data.title, 'Example: Air quality basics');
      assert.equal(detail.data.code, workshopCode);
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
        [
          ['Read the Air Quality Index', 1, 1, 4],
          ['Make a smoke-day plan', 2, 1, 2],
        ],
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
      await giveOrganizationRole(api, {
        organizationId: harborOrg,
        roleCode: 'guardian',
        administrator: harbor,
        person: other,
      });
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
      store.stop();
      await api?.close();
    }
  },
);
