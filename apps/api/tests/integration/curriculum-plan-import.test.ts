import assert from 'node:assert/strict';
import test from 'node:test';
import { compileCurriculumScaffold } from '../../src/modules/programs/curriculum-scaffold.js';
import {
  accountMailbox,
  createAccount,
  foundSite,
  giveOrganizationRole,
} from './support/builders.js';
import {
  coursesUnlikeTheirPlan,
  curriculumAuthor,
  curriculumStore,
  exampleFiles,
  twoCoursePlan,
  type PlannedFile,
} from './support/curriculum-package.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

const template = 'm1-l2-plan-template';

void test(
  'An author imports a curriculum plan as private drafts, loads its content and reads it back; a ready course is published only after a review of its content, and other organizations are refused',
  disposableRun,
  async () => {
    const store = curriculumStore();
    const mailbox = accountMailbox();
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({
        database: 'becomuna_test_curriculum_plan_import',
        poolMax: 2,
        app: { ...store.options, ...mailbox.options },
      });
      store.start();
      const { client, credentials, database } = api;

      // Two organizations, each with a founder who also imports curriculum,
      // and a second person who reviews it in the first.
      const harbor = await foundSite(api, mailbox, {
        email: 'harbor@example.test',
        siteName: 'Harbor Site',
      });
      const other = await foundSite(api, mailbox, {
        email: 'other@example.test',
        siteName: 'Other Site',
      });
      const account = await createAccount(api, mailbox, {
        email: 'reviewer@example.test',
        purpose: 'personal',
        givenName: 'Mary',
        familyName: 'Jackson',
      });
      const reviewer = {
        credential: account.credential ?? '',
        personId: account.personId,
      };
      for (const [person, site] of [
        [other, other],
        [reviewer, harbor],
        [harbor, harbor],
      ] as const) {
        await giveOrganizationRole(api, {
          organizationId: site.organizationId,
          roleCode: 'registrar',
          administrator: site,
          person,
        });
      }
      const author = curriculumAuthor(api, store, harbor);
      const stranger = curriculumAuthor(api, store, other);
      const as = (person: { credential: string }) =>
        credentials.replace(person.credential);
      const status = async (result: Promise<{ response: Response }>) =>
        (await result).response.status;

      const plan = twoCoursePlan();
      const files = new Map(
        exampleFiles().map((file) => [file.assetKey, file]),
      );
      const example = (assetKey: string) => files.get(assetKey)!;
      const guide: PlannedFile = {
        assetKey: 'leader-guide',
        bytes: Buffer.from(plan.lessons[0]!.teacherGuide ?? ''),
        contentType: 'text/plain',
      };
      const video: PlannedFile = {
        assetKey: 'm1-l1-video',
        bytes: Buffer.from('Stands in for a video.'),
        contentType: 'video/mp4',
      };
      const courseCount = () =>
        database.read(
          `SELECT count(*) FROM courses WHERE publisher_id='${harbor.organizationId}'`,
        );
      const linked = (assetId: string, courseVersionId?: string) =>
        database.read(
          `SELECT count(*) FROM activity_assets aa
           JOIN activities a ON a.id=aa.activity_id JOIN lessons l ON l.id=a.lesson_id
           JOIN course_units u ON u.id=l.unit_id WHERE aa.asset_id='${assetId}'
           ${courseVersionId ? `AND u.course_version_id='${courseVersionId}'` : ''}`,
        );

      // Nothing is created without rights, from a plan that is not valid, or
      // from a file that was registered by name and never uploaded.
      assert.equal(
        await status(
          author.importPlan(await author.uploadJson(plan, { rights: false })),
        ),
        404,
      );
      const broken = await author.importPlan(
        await author.uploadJson({ ...plan, assets: plan.assets.slice(1) }),
      );
      assert.equal(broken.response.status, 422);
      assert.match(broken.error?.message ?? '', /m1-l1-reading/);
      assert.equal(
        await status(
          author.importPlan(
            await author.upload(Buffer.from('{'), 'application/json'),
          ),
        ),
        422,
      );
      const register = async (digest: string, mimeType: string) => {
        const registered = await client.POST('/api/v1/curriculum/assets', {
          headers: author.headers,
          body: {
            operationId: harbor.operationId,
            storageKey: `elsewhere/${digest}`,
            mimeType,
            digest,
            idempotencyKey: `curriculum-register-${digest}`,
          },
        });
        assert.ok(registered.data, JSON.stringify(registered.error));
        const uploadId = registered.data.assetId;
        return {
          uploadId,
          digest,
          rightsGrantId: await author.grantRights(uploadId),
        };
      };
      const unmanaged = await author.importPlan(
        await register('a'.repeat(64), 'application/json'),
      );
      assert.ok(unmanaged.response.status >= 400);
      assert.equal(courseCount(), '0');

      // A plan is imported whole or not at all: when its second course cannot
      // be created, its first is not either.
      const taken = compileCurriculumScaffold(
        { ...plan, packageKey: 'taken' },
        harbor.organizationId,
      ).candidates[1]!.courseId;
      const holder = await client.POST('/api/v1/curriculum/drafts', {
        headers: author.headers,
        body: {
          operationId: harbor.operationId,
          title: 'Holds the code',
          code: `CP-${taken}`,
          revision: 1,
          units: [
            {
              title: 'Unit',
              lessons: [
                {
                  title: 'Lesson',
                  activities: [{ title: 'Read', kind: 'reading' }],
                },
              ],
            },
          ],
          idempotencyKey: 'holds-the-code',
        },
      });
      assert.ok(holder.data, JSON.stringify(holder.error));
      assert.equal(
        await status(
          author.importPlan(
            await author.uploadJson({ ...plan, packageKey: 'taken' }),
          ),
        ),
        409,
      );
      assert.equal(courseCount(), '1');
      assert.deepEqual((await author.list()).data?.items, []);

      // The plan becomes private drafts; importing it again changes nothing.
      const planFile = await author.uploadJson(plan);
      const imported = await author.importPlan(planFile);
      assert.ok(imported.data, JSON.stringify(imported.error));
      assert.equal(imported.data.replayed, false);
      const { importId } = imported.data;
      assert.deepEqual((await author.importPlan(planFile)).data, {
        importId,
        replayed: true,
      });
      assert.equal(
        await status(
          author.importPlan(
            await author.uploadJson({ ...plan, title: 'A different plan' }),
          ),
        ),
        409,
      );
      assert.equal(courseCount(), '3');
      assert.equal(
        database.read(
          `SELECT count(*) FROM domain_events WHERE aggregate_id='${importId}'
             AND event_kind='curriculum_plan.scaffolded'`,
        ),
        '1',
      );

      // Both courses' records say what the plan says, the shared lesson too.
      assert.equal(coursesUnlikeTheirPlan(database), '');

      const before = await author.read(importId);
      assert.ok(before.data, JSON.stringify(before.error));
      assert.equal(before.response.headers.get('cache-control'), 'no-store');
      assert.equal(before.data.title, plan.title);
      assert.deepEqual(
        before.data.courses.map((course) => [
          course.title,
          course.state,
          course.unitCount,
          course.lessonCount,
          course.activityCount,
        ]),
        [
          ['Example: Air quality basics', 'draft', 1, 2, 7],
          ['Example: Smoke-day planning', 'draft', 1, 1, 3],
        ],
      );
      // Slides cannot be shown in a reading activity; everything else loads.
      const contents = async () =>
        (await author.view(importId)).content.map((item) => [
          item.assetKey,
          item.state,
          item.loadable,
          item.linkedPlacementCount,
          item.placementCount,
        ]);
      assert.deepEqual(await contents(), [
        ['m1-l1-reading', 'planned', true, 0, 1],
        ['m1-l1-video', 'planned', true, 0, 3],
        ['m1-l1-worksheet', 'planned', true, 0, 1],
        [template, 'planned', true, 0, 2],
        ['leader-guide', 'planned', true, 0, 3],
        ['slides', 'planned', false, 0, 1],
      ]);
      const [full, smoke] = before.data.courses.map(
        (course) => course.courseVersionId,
      ) as [string, string];
      // The drafts are ordinary curriculum of the organization.
      const course = await client.GET(
        '/api/v1/organizations/{organizationId}/curriculum/{courseId}',
        {
          headers: author.headers,
          params: {
            path: {
              organizationId: harbor.organizationId,
              courseId: before.data.courses[0]!.courseId,
            },
          },
        },
      );
      assert.equal(course.data?.versions[0]?.state, 'draft');

      // Missing required content blocks approval, not rejection.
      const releaseOf = async (index: 0 | 1) =>
        (await author.view(importId)).courses[index]!.release;
      const empty = await releaseOf(1);
      assert.deepEqual(empty.blockers, [
        {
          assetKey: template,
          title: 'Household smoke-day plan',
          reason: 'not_loaded',
        },
      ]);
      assert.deepEqual([empty.ready, empty.review], [false, 'none']);
      const review = (
        digest: string,
        decision?: 'approved' | 'rejected',
        key?: string,
      ) => author.review(importId, smoke, digest, decision, key);
      assert.equal(await status(review(empty.contentDigest)), 422);
      assert.ok((await review(empty.contentDigest, 'rejected')).data);
      assert.equal((await releaseOf(1)).review, 'rejected');
      assert.equal(await status(author.openFile(importId, template)), 404);

      // A batch is refused whole when one file is wrong: its type, its kind,
      // its place, or where it came from.
      const planned = await author.upload(
        example(template).bytes,
        example(template).contentType,
      );
      const worksheet = example('m1-l1-worksheet');
      const refusedWith = async (
        name: string,
        entry: Parameters<typeof author.batchOf>[2][number],
      ) => {
        const batch = await author.batchOf(importId, name, [
          { assetKey: template, file: planned },
          entry,
        ]);
        const { response } = await author.load(importId, batch);
        assert.ok(response.status >= 400 && response.status < 500, name);
        assert.equal(linked(planned.uploadId), '0', name);
      };
      const sheet = await author.upload(worksheet.bytes, worksheet.contentType);
      await refusedWith('wrong-type', { assetKey: 'm1-l1-video', file: sheet });
      await refusedWith('wrong-kind', {
        assetKey: 'm1-l1-worksheet',
        kind: 'reading',
        file: sheet,
      });
      await refusedWith('cannot-hold', {
        assetKey: 'slides',
        file: await author.upload(
          Buffer.from('Stands in for slides.'),
          'application/pdf',
        ),
      });
      await refusedWith('not-uploaded', {
        assetKey: 'm1-l1-worksheet',
        file: await register('b'.repeat(64), 'text/html'),
      });

      // One file loads into both courses; a repeat is the same batch.
      const firstBatch = await author.batchOf(importId, 'first', [
        { assetKey: template, file: planned },
      ]);
      const loaded = await author.load(importId, firstBatch);
      assert.ok(loaded.data, JSON.stringify(loaded.error));
      assert.deepEqual(
        [loaded.data.contentCount, loaded.data.replayed],
        [1, false],
      );
      assert.equal(
        (await author.load(importId, firstBatch)).data?.replayed,
        true,
      );
      assert.equal(
        await status(
          author.load(
            importId,
            await author.batchOf(importId, 'second', [
              { assetKey: template, file: planned },
            ]),
          ),
        ),
        409,
      );
      assert.equal(linked(planned.uploadId), '2');
      assert.deepEqual((await contents())[3], [
        template,
        'loaded',
        false,
        2,
        2,
      ]);
      assert.deepEqual(
        (await author.view(importId)).courses.map(({ deliveryPlans }) => [
          deliveryPlans[0]?.requiredLoaded,
          deliveryPlans[0]?.requiredCount,
        ]),
        [
          [1, 3],
          [1, 1],
        ],
      );
      assert.deepEqual(
        (await author.list()).data?.items.map((item) => [
          item.importId,
          item.courseCount,
          item.contentCount,
          item.loadedCount,
        ]),
        [[importId, 2, 6, 1]],
      );

      // An ordinary review does not name the content, so it releases nothing.
      const versionState = (version: string) =>
        database.read(
          `SELECT state FROM course_versions WHERE id='${version}'`,
        );
      const ordinary = await client.POST('/api/v1/curriculum/reviews', {
        headers: author.headers,
        body: {
          operationId: harbor.operationId,
          courseVersionId: smoke,
          decision: 'approved',
          idempotencyKey: 'ordinary-review',
        },
      });
      assert.ok(ordinary.data, JSON.stringify(ordinary.error));
      assert.equal(await status(author.publish(smoke)), 422);
      assert.equal(versionState(smoke), 'draft');
      // The API never lets a caller word the claim. The command behind it
      // still refuses one that poses as an import review.
      assert.throws(
        () =>
          database.admin(
            `SELECT set_config('becomuna.actor_person_id',actor_person_id::text,false),
                    set_config('becomuna.account_id',account_id::text,false)
               FROM auth_sessions WHERE actor_person_id='${harbor.personId}'
               ORDER BY authenticated_at DESC LIMIT 1;
             SELECT r.* FROM auth_sessions s,
               becomuna_auth.review_curriculum(s.id,s.token_digest,'${harbor.operationId}',
                 '${smoke}',gen_random_uuid(),'approved',
                 'curriculum-plan-review/v1:${empty.contentDigest}') r
              WHERE s.actor_person_id='${harbor.personId}' AND s.revoked_at IS NULL`,
          ),
        /curriculum review is invalid/,
      );

      // The other course still needs two files; this one is ready, and its
      // earlier rejection was of other content.
      const incomplete = await releaseOf(0);
      assert.deepEqual(
        incomplete.blockers.map(({ assetKey, reason }) => [assetKey, reason]),
        [
          ['m1-l1-reading', 'not_loaded'],
          ['m1-l1-worksheet', 'not_loaded'],
        ],
      );
      const ready = await releaseOf(1);
      assert.deepEqual([ready.ready, ready.review], [true, 'outdated']);
      assert.notEqual(ready.contentDigest, empty.contentDigest);
      assert.equal(await status(review(empty.contentDigest)), 409);

      // A second person opens the file and approves; a repeat is the same
      // review, and a different decision is not.
      as(reviewer);
      const opened = await author.openFile(importId, template);
      assert.equal(opened.data?.assetId, planned.uploadId);
      assert.deepEqual(store.open(opened.data.url), example(template).bytes);
      const approved = await review(
        ready.contentDigest,
        'approved',
        'approval',
      );
      assert.ok(approved.data, JSON.stringify(approved.error));
      assert.deepEqual(
        (await review(ready.contentDigest, 'approved', 'approval')).data,
        approved.data,
      );
      assert.equal(
        await status(review(ready.contentDigest, 'rejected', 'approval')),
        409,
      );
      as(harbor);
      assert.equal((await releaseOf(1)).review, 'approved');

      // Content loaded after the approval needs a new review.
      const [film] = await author.loadFiles(importId, 'video', [video]);
      const changed = await releaseOf(1);
      assert.deepEqual([changed.ready, changed.review], [true, 'outdated']);
      assert.equal(await status(author.publish(smoke)), 422);
      as(reviewer);
      assert.ok((await review(changed.contentDigest)).data);
      as(harbor);
      const published = await author.publish(smoke);
      assert.ok(published.data, JSON.stringify(published.error));
      assert.deepEqual(
        [versionState(smoke), versionState(full)],
        ['published', 'draft'],
      );
      const manifest = (version: string) =>
        database.read(
          `SELECT string_agg(m.approved_by::text||' '||i.asset_id::text,E'\\n' ORDER BY i.asset_id::text)
           FROM content_manifests m JOIN content_manifest_items i ON i.manifest_id=m.id
           WHERE m.course_version_id='${version}'`,
        );
      const approvedFiles = (by: string, assetIds: string[]) =>
        [...assetIds]
          .sort()
          .map((assetId) => `${by} ${assetId}`)
          .join('\n');
      assert.equal(
        manifest(smoke),
        approvedFiles(reviewer.personId, [
          planned.uploadId,
          film!.file.uploadId,
        ]),
      );
      assert.equal(
        await status(review(changed.contentDigest, 'rejected')),
        422,
      );

      // Later content reaches the draft and leaves the published course alone.
      const [reading] = await author.loadFiles(importId, 'rest', [
        example('m1-l1-reading'),
        worksheet,
        guide,
      ]);
      const guideId = database.read(
        `SELECT DISTINCT aa.asset_id FROM activity_assets aa JOIN assets a ON a.id=aa.asset_id
         WHERE a.mime_type='text/plain'`,
      );
      assert.deepEqual(
        [linked(guideId, full), linked(guideId, smoke)],
        ['2', '0'],
      );
      assert.deepEqual(
        (await author.view(importId)).courses.map((item) => [
          item.state,
          item.release.ready,
        ]),
        [
          ['draft', true],
          ['published', true],
        ],
      );

      // An importer may approve their own course. Once a later revision is
      // imported, though, the older draft is not published any more.
      const complete = await releaseOf(0);
      assert.ok(
        (await author.review(importId, full, complete.contentDigest)).data,
      );
      const revised = await author.importPlan(
        await author.uploadJson({ ...plan, revision: 2 }),
      );
      assert.ok(revised.data, JSON.stringify(revised.error));
      const overtaken = await author.publish(full);
      assert.equal(overtaken.response.status, 422);
      assert.match(overtaken.error?.message ?? '', /later revision/i);
      assert.equal(versionState(full), 'draft');
      assert.ok((await author.discard(revised.data.importId)).data);

      // A workspace for one operation has no authority over imports.
      const organizationHeaders = { ...author.headers };
      Object.assign(author.headers, {
        'X-Becomuna-Operation': harbor.operationId,
      });
      for (const attempt of [
        () => author.read(importId),
        () => author.list(),
        () => author.check(plan),
        () => author.load(importId, firstBatch),
        () => author.discard(importId),
      ]) {
        assert.equal(await status(attempt()), 403);
      }
      Reflect.deleteProperty(author.headers, 'X-Becomuna-Operation');
      assert.deepEqual(author.headers, organizationHeaders);

      // Another organization's author can use none of it, from their own
      // workspace or from this one, nor carry its files into a revision.
      as(other);
      for (const attempt of [
        () => stranger.read(importId),
        () => stranger.importPlan(planFile),
        () => stranger.load(importId, firstBatch),
        () => stranger.openFile(importId, template),
        () => stranger.review(importId, full, complete.contentDigest),
        () => stranger.discard(importId),
        () => author.read(importId),
        () => author.discard(importId),
      ]) {
        assert.equal(await status(attempt()), 404);
      }
      assert.deepEqual((await stranger.list()).data?.items, []);
      assert.equal(
        await status(
          stranger.importPlan(
            await stranger.uploadJson({ ...plan, revision: 2 }),
          ),
        ),
        422,
      );
      const own = await stranger.importPlan(await stranger.uploadJson(plan));
      assert.ok(own.data, JSON.stringify(own.error));
      assert.ok(
        (await stranger.view(own.data.importId)).content.every(
          (item) => item.state === 'planned',
        ),
      );
      // A draft that something else refers to is not discarded.
      const offering = await client.POST('/api/v1/offerings/publications', {
        headers: stranger.headers,
        body: {
          operationId: other.operationId,
          programTitle: 'Clean air',
          offeringTitle: 'Clean air',
          description: 'Asks for a course that is still being written.',
          revision: 1,
          creditEligible: false,
          idempotencyKey: 'clean-air-offering',
        },
      });
      assert.ok(offering.data, JSON.stringify(offering.error));
      const required = await client.POST('/api/v1/learning-requirements', {
        headers: stranger.headers,
        body: {
          operationId: other.operationId,
          offeringVersionId: offering.data.offeringVersionId,
          requiredCourseVersionId: (await stranger.view(own.data.importId))
            .courses[1]!.courseVersionId,
          rule: {},
          idempotencyKey: 'clean-air-requirement',
        },
      });
      assert.ok(required.data, JSON.stringify(required.error));
      const inUse = await stranger.view(own.data.importId);
      const kept = await stranger.discard(own.data.importId);
      assert.equal(kept.response.status, 422);
      assert.match(kept.error?.message ?? '', /uses a draft from this plan/);
      assert.deepEqual(await stranger.view(own.data.importId), inUse);
      as(harbor);

      // The readback counts real links instead of trusting the import record.
      // Nothing in the product removes one, so the loss is made here.
      const [lostActivity] = (
        await client.GET(
          '/api/v1/curriculum/versions/{courseVersionId}/lessons',
          {
            headers: author.headers,
            params: { path: { courseVersionId: full } },
          },
        )
      ).data!.items[1]!.activities.slice(1);
      database.admin(
        `DELETE FROM activity_assets WHERE asset_id='${planned.uploadId}'
           AND activity_id='${lostActivity!.activityId}'`,
      );
      assert.deepEqual((await contents())[3], [
        template,
        'placement_missing',
        false,
        1,
        2,
      ]);
      assert.deepEqual(
        (await releaseOf(0)).blockers.map(({ reason }) => reason),
        ['not_placed'],
      );
      assert.equal(await status(author.publish(full)), 422);
      assert.equal(await status(author.load(importId, firstBatch)), 422);

      // Withdrawn rights show at once and stop publication and loading. No
      // API operation withdraws instruction rights yet.
      const withdraw = (rightsGrantId: string) =>
        database.admin(
          `UPDATE asset_rights_grants SET revoked_at=now(),revoked_by='${harbor.personId}'
             WHERE id='${rightsGrantId}'`,
        );
      withdraw(reading!.file.rightsGrantId);
      const lapsed = await author.view(importId);
      assert.equal(lapsed.content[0]?.state, 'rights_lapsed');
      assert.deepEqual(
        lapsed.courses[0]?.release.blockers.map(({ assetKey, reason }) => [
          assetKey,
          reason,
        ]),
        [
          ['m1-l1-reading', 'rights_lapsed'],
          [template, 'not_placed'],
        ],
      );
      assert.equal(await status(author.publish(full)), 422);
      withdraw(planFile.rightsGrantId);
      const closed = await author.view(importId);
      assert.equal(closed.sourceRightsCurrent, false);
      assert.equal(closed.courses[0]?.release.ready, false);
      assert.equal(await status(author.openFile(importId, template)), 200);
      assert.equal(await status(author.load(importId, firstBatch)), 422);
      assert.ok((await author.importPlan(planFile)).response.status >= 400);
    } finally {
      store.stop();
      await api?.close();
    }
  },
);
