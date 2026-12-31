import assert from 'node:assert/strict';
import test from 'node:test';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

const HARBOR = 'f1000000-0000-4000-8000-000000000001';
const WRITING = 'f1000000-0000-4000-8000-000000000030';
const ADA = 'f1000000-0000-4000-8000-000000000020';
const ADA_WRITING = 'f1000000-0000-4000-8000-000000000035';
const UMA = 'f1000000-0000-4000-8000-000000000027';
const HOUR = 60 * 60 * 1000;

function hoursFromNow(hours: number): string {
  return new Date(Date.now() + hours * HOUR).toISOString();
}

void test(
  'A teacher puts published work right and comments on submissions',
  disposableRun,
  async (context) => {
    const api = await startDisposableApi({
      database: 'becomuna_test_published_work_api',
    });
    const { client } = api;
    const classPath = { params: { path: { classId: WRITING } } };
    const items = '/api/v1/classes/{classId}/gradebook-items' as const;
    const item = '/api/v1/classes/{classId}/gradebook-items/{itemId}' as const;
    const removal =
      '/api/v1/classes/{classId}/gradebook-items/{itemId}/removal' as const;
    const correction =
      '/api/v1/classes/{classId}/assignments/{assignmentId}/correction' as const;
    const comments =
      '/api/v1/classes/{classId}/submission-revisions/{revisionId}/comments' as const;
    const learnerComments =
      '/api/v1/learners/{learnerId}/classes/{classId}/submission-comments' as const;
    const as = async (subject: string) => {
      await api.signIn(subject);
      api.selectOrganization(HARBOR);
    };
    const publish = async (title: string, recipients?: string[]) => {
      const created = await client.POST(
        '/api/v1/classes/{classId}/assignments',
        {
          ...classPath,
          body: {
            title,
            instructions: 'Write one page.',
            dueAt: hoursFromNow(48),
            idempotencyKey: `published-work-create-${title}`,
          },
        },
      );
      const assignmentId = created.data?.assignmentId ?? '';
      const published = await client.POST(
        '/api/v1/assignments/{assignmentId}/publish',
        {
          params: { path: { assignmentId } },
          body: {
            revisionId: created.data?.revisionId ?? '',
            maxPoints: '20',
            ...(recipients ? { recipientEnrollmentIds: recipients } : {}),
            idempotencyKey: `published-work-publish-${title}`,
          },
        },
      );
      assert.equal(
        published.response.status,
        200,
        JSON.stringify(published.error),
      );
      return assignmentId;
    };
    const staffAssignment = async (assignmentId: string) => {
      const listed = await client.GET(
        '/api/v1/classes/{classId}/staff-assignments',
        classPath,
      );
      const row = listed.data?.items.find(
        (entry) => entry.assignmentId === assignmentId,
      );
      assert.ok(row);
      return row;
    };
    const received = async () => {
      const mine = await client.GET(
        '/api/v1/classes/{classId}/assignments',
        classPath,
      );
      assert.equal(mine.response.status, 200, JSON.stringify(mine.error));
      return (mine.data?.items ?? []).map((entry) => entry.title).sort();
    };
    const found = async (query: string) => {
      const read = await client.GET('/api/v1/me/record-search', {
        params: { query: { query, organizationId: HARBOR } },
      });
      assert.equal(read.response.status, 200, JSON.stringify(read.error));
      return read.data?.items.map(({ kind, id, classId }) => [
        kind,
        id,
        classId,
      ]);
    };
    let story = '';
    let chosen = '';
    let revisionId = '';
    let submissionId = '';

    try {
      await context.test('learners who join later get open work', async () => {
        await as('teacher-a');
        story = await publish('Story');
        await as('staff-a');
        await client.POST('/api/v1/classes/{classId}/registration', {
          ...classPath,
          body: {
            open: true,
            audience: 'open',
            idempotencyKey: 'published-work-registration',
          },
        });
        const joined = await client.POST('/api/v1/class-enrollments', {
          body: {
            classId: WRITING,
            personId: UMA,
            creditMode: 'noncredit',
            idempotencyKey: 'published-work-join',
          },
        });
        assert.equal(joined.response.status, 200, JSON.stringify(joined.error));
        await api.signIn('outsider');
        assert.deepEqual(await received(), ['Story']);
        // Staff see what the class belongs to and what happened to it.
        const record = {
          params: {
            path: { kind: 'class' as const, recordId: WRITING },
            query: { organizationId: HARBOR },
          },
        };
        const connections = async () => [
          await client.GET(
            '/api/v1/me/records/{kind}/{recordId}/related',
            record,
          ),
          await client.GET(
            '/api/v1/me/records/{kind}/{recordId}/history',
            record,
          ),
        ];
        for (const refused of await connections())
          assert.equal(refused.response.status, 404);
        await as('staff-a');
        const [related, history] = await connections();
        assert.equal(related?.response.status, 200, JSON.stringify(related));
        assert.equal(history?.response.status, 200, JSON.stringify(history));
        assert.ok(
          history.data?.items.some(
            (step) =>
              'event' in step && step.event === 'class.registration_opened',
          ),
        );

        await as('teacher-a');
        chosen = await publish('Chosen', [
          joined.data?.classEnrollmentId ?? '',
        ]);
        // Search finds work for its teacher and for whoever it was given to,
        // with the class its page is in.
        assert.deepEqual(await found('chosen'), [
          ['class_assignment', chosen, WRITING],
        ]);
        await as('learner-a');
        assert.deepEqual(await found('chosen'), []);
        await as('teacher-a');
        assert.equal((await staffAssignment(story)).forEveryone, true);
        assert.equal((await staffAssignment(chosen)).forEveryone, false);
        const path = {
          params: { path: { classId: WRITING, assignmentId: chosen } },
        };
        const without = await client.GET(
          '/api/v1/classes/{classId}/assignments/{assignmentId}/learners-without',
          path,
        );
        assert.deepEqual(
          without.data?.items.map((row) => row.classEnrollmentId),
          [ADA_WRITING],
          JSON.stringify(without.error),
        );
        const given = await client.POST(
          '/api/v1/classes/{classId}/assignments/{assignmentId}/learners',
          {
            ...path,
            body: {
              classEnrollmentId: ADA_WRITING,
              idempotencyKey: 'published-work-give-ada',
            },
          },
        );
        assert.equal(given.response.status, 200, JSON.stringify(given.error));
        await as('learner-a');
        assert.ok((await received()).includes('Chosen'));
        assert.deepEqual(await found('chosen'), [
          ['assignment', chosen, WRITING],
        ]);
      });

      await context.test('a correction keeps what was handed in', async () => {
        await as('learner-a');
        const sent = await client.POST(
          '/api/v1/assignments/{assignmentId}/submissions',
          {
            params: { path: { assignmentId: story } },
            body: {
              response: { text: 'Snow fell all night.' },
              idempotencyKey: 'published-work-submit',
            },
          },
        );
        assert.equal(sent.response.status, 201, JSON.stringify(sent.error));
        await as('teacher-a');
        const before = await staffAssignment(story);
        const body = {
          expectedRevision: before.revision,
          title: 'Short story',
          instructions: 'Write two pages.',
          dueAt: hoursFromNow(72),
          maxPoints: '25',
          forEveryone: true,
          idempotencyKey: 'published-work-correct',
        };
        const path = {
          params: { path: { classId: WRITING, assignmentId: story } },
        };
        const corrected = await client.PUT(correction, { ...path, body });
        assert.equal(
          corrected.response.status,
          200,
          JSON.stringify(corrected.error),
        );
        const repeat = await client.PUT(correction, { ...path, body });
        assert.equal(repeat.data?.revision, corrected.data?.revision);
        const stale = await client.PUT(correction, {
          ...path,
          body: { ...body, idempotencyKey: 'published-work-stale' },
        });
        assert.equal(stale.response.status, 409);
        const past = await client.PUT(correction, {
          ...path,
          body: {
            ...body,
            expectedRevision: corrected.data?.revision ?? 0,
            dueAt: hoursFromNow(-1),
            idempotencyKey: 'published-work-past',
          },
        });
        assert.equal(past.response.status, 422);
        assert.match(past.error?.message ?? '', /still ahead/);
        const after = await staffAssignment(story);
        assert.equal(after.title, 'Short story');
        assert.equal(Number(after.maxPoints), 25);
        assert.equal(after.dueAt, body.dueAt);

        const submissions = await client.GET(
          '/api/v1/classes/{classId}/submissions',
          classPath,
        );
        const row = submissions.data?.items.find(
          (entry) => entry.assignmentId === story,
        );
        assert.equal(row?.responseText, 'Snow fell all night.');
        revisionId = row?.revisionId ?? '';
        submissionId = row?.id ?? '';
        const graded = await client.POST(
          '/api/v1/submissions/{submissionId}/grades',
          {
            params: { path: { submissionId } },
            body: {
              points: '22',
              feedback: 'Vivid.',
              expectedHead: 0,
              idempotencyKey: 'published-work-grade',
            },
          },
        );
        assert.equal(graded.response.status, 200, JSON.stringify(graded.error));
        const fewer = await client.PUT(correction, {
          ...path,
          body: {
            ...body,
            expectedRevision: after.revision,
            maxPoints: '20',
            idempotencyKey: 'published-work-fewer',
          },
        });
        assert.equal(fewer.response.status, 422);
        assert.match(fewer.error?.message ?? '', /higher score/);

        await as('learner-a');
        const refused = await client.PUT(correction, { ...path, body });
        assert.ok([403, 404].includes(refused.response.status));
      });

      await context.test('comments wait for the grade', async () => {
        await as('teacher-a');
        const path = { params: { path: { classId: WRITING, revisionId } } };
        const body = {
          anchor: {
            kind: 'text' as const,
            start: 0,
            end: 9,
            quote: 'Snow fell',
          },
          comment: 'A strong opening.',
          idempotencyKey: 'published-work-comment',
        };
        const added = await client.POST(comments, { ...path, body });
        assert.equal(added.response.status, 200, JSON.stringify(added.error));
        const repeat = await client.POST(comments, { ...path, body });
        assert.equal(repeat.data?.commentId, added.data?.commentId);
        const elsewhere = await client.POST(comments, {
          ...path,
          body: {
            ...body,
            anchor: { ...body.anchor, quote: 'Rain fell' },
            idempotencyKey: 'published-work-elsewhere',
          },
        });
        assert.equal(elsewhere.response.status, 422);
        const listed = await client.GET(comments, path);
        assert.deepEqual(listed.data?.items[0]?.anchor, body.anchor);
        assert.equal(listed.data?.items[0]?.own, true);
        assert.equal(listed.data?.items[0]?.shownToLearner, false);

        const learnerPath = {
          params: { path: { learnerId: ADA, classId: WRITING } },
        };
        await as('learner-a');
        const early = await client.GET(learnerComments, learnerPath);
        assert.deepEqual(early.data?.items, [], JSON.stringify(early.error));
        await as('teacher-a');
        const review = await client.GET(
          '/api/v1/classes/{classId}/submissions',
          classPath,
        );
        const release = await client.POST(
          '/api/v1/grade-revisions/{revisionId}/release',
          {
            params: {
              path: {
                revisionId:
                  review.data?.items.find((entry) => entry.id === submissionId)
                    ?.releasableGradeRevisionId ?? '',
              },
            },
          },
        );
        assert.equal(
          release.response.status,
          200,
          JSON.stringify(release.error),
        );
        await as('learner-a');
        const shown = await client.GET(learnerComments, learnerPath);
        assert.equal(shown.data?.items[0]?.comment, 'A strong opening.');
        assert.equal(shown.data?.items[0]?.submissionId, submissionId);
        await api.signIn('outsider');
        const other = await client.GET(learnerComments, learnerPath);
        assert.equal(other.response.status, 404);
        await as('teacher-a');
        const removed = await client.DELETE(
          '/api/v1/classes/{classId}/submission-comments/{commentId}',
          {
            params: {
              path: {
                classId: WRITING,
                commentId: added.data?.commentId ?? '',
              },
            },
          },
        );
        assert.equal(removed.response.status, 200);
        assert.deepEqual((await client.GET(comments, path)).data?.items, []);
      });

      await context.test('a learner in the class is refused', async () => {
        await as('teacher-a');
        const revision = { params: { path: { classId: WRITING, revisionId } } };
        const comment = {
          anchor: {
            kind: 'text' as const,
            start: 0,
            end: 9,
            quote: 'Snow fell',
          },
          comment: 'Only a teacher writes here.',
          idempotencyKey: 'published-work-refusal',
        };
        const added = await client.POST(comments, {
          ...revision,
          body: comment,
        });
        assert.equal(added.response.status, 200, JSON.stringify(added.error));
        const commentId = added.data?.commentId ?? '';
        const { itemId } = await staffAssignment(story);
        const assignment = {
          params: { path: { classId: WRITING, assignmentId: story } },
        };
        const terms = {
          title: 'Mine now',
          maxPoints: '1',
          countsAt: hoursFromNow(1),
        };

        await as('learner-a');
        const refused = [
          await client.GET(comments, revision),
          await client.POST(comments, {
            ...revision,
            body: { ...comment, idempotencyKey: 'published-work-learner-note' },
          }),
          await client.DELETE(
            '/api/v1/classes/{classId}/submission-comments/{commentId}',
            { params: { path: { classId: WRITING, commentId } } },
          ),
          await client.GET(
            '/api/v1/classes/{classId}/assignments/{assignmentId}/learners-without',
            assignment,
          ),
          await client.POST(
            '/api/v1/classes/{classId}/assignments/{assignmentId}/learners',
            {
              ...assignment,
              body: {
                classEnrollmentId: ADA_WRITING,
                idempotencyKey: 'published-work-learner-give',
              },
            },
          ),
          await client.GET('/api/v1/classes/{classId}/removed-work', classPath),
          await client.PUT(item, {
            params: { path: { classId: WRITING, itemId: itemId ?? '' } },
            body: { ...terms, expected: terms },
          }),
        ];
        for (const [index, answer] of refused.entries())
          assert.ok(
            [403, 404].includes(answer.response.status),
            `${index}: ${answer.response.status}`,
          );
        await as('teacher-a');
        assert.deepEqual(
          (await client.GET(comments, revision)).data?.items.map(
            (entry) => entry.id,
          ),
          [commentId],
        );
        await client.DELETE(
          '/api/v1/classes/{classId}/submission-comments/{commentId}',
          { params: { path: { classId: WRITING, commentId } } },
        );
      });

      await context.test('work is removed and put back', async () => {
        const { itemId } = await staffAssignment(story);
        const path = {
          params: { path: { classId: WRITING, itemId: itemId ?? '' } },
        };
        const grade = async () =>
          (
            await client.GET(
              '/api/v1/learners/{learnerId}/classes/{classId}/current-grade',
              { params: { path: { learnerId: ADA, classId: WRITING } } },
            )
          ).data;
        const before = await grade();
        const removed = await client.PUT(removal, {
          ...path,
          body: { removed: true },
        });
        assert.equal(
          removed.response.status,
          200,
          JSON.stringify(removed.error),
        );
        assert.notDeepEqual(await grade(), before);
        const kept = await client.GET(
          '/api/v1/classes/{classId}/removed-work',
          classPath,
        );
        assert.equal(kept.data?.items[0]?.title, 'Short story');
        assert.equal(kept.data?.items[0]?.recordedCount, 1);
        await as('learner-a');
        assert.equal((await received()).includes('Short story'), false);
        const refused = await client.PUT(removal, {
          ...path,
          body: { removed: false },
        });
        assert.ok([403, 404].includes(refused.response.status));
        await as('teacher-a');
        await client.PUT(removal, { ...path, body: { removed: false } });
        assert.deepEqual(await grade(), before);
      });

      await context.test('offline work is corrected', async () => {
        const first = {
          title: 'Papr test',
          maxPoints: '50',
          countsAt: hoursFromNow(-3),
        };
        const created = await client.POST(items, {
          ...classPath,
          body: {
            ...first,
            category: 'offline_work',
            idempotencyKey: 'published-work-paper',
          },
        });
        const path = {
          params: {
            path: { classId: WRITING, itemId: created.data?.itemId ?? '' },
          },
        };
        const body = { ...first, title: 'Paper test', expected: first };
        const corrected = await client.PUT(item, { ...path, body });
        assert.equal(
          corrected.response.status,
          200,
          JSON.stringify(corrected.error),
        );
        const stale = await client.PUT(item, {
          ...path,
          body: { ...body, title: 'Another name' },
        });
        assert.equal(stale.response.status, 409);
        const listed = await client.GET(items, classPath);
        assert.ok(listed.data?.items.some((row) => row.title === 'Paper test'));
      });

      await context.test('saved comments belong to one teacher', async () => {
        const saved = '/api/v1/me/saved-comments' as const;
        const kept = await client.POST(saved, {
          body: {
            body: 'Show your working',
            idempotencyKey: 'published-work-saved',
          },
        });
        assert.equal(kept.response.status, 200, JSON.stringify(kept.error));
        const again = await client.POST(saved, {
          body: {
            body: 'Show your working',
            idempotencyKey: 'published-work-saved-again',
          },
        });
        assert.equal(again.data?.id, kept.data?.id);
        await as('learner-a');
        const refused = await client.POST(saved, {
          body: { body: 'Mine', idempotencyKey: 'published-work-learner' },
        });
        assert.ok([403, 404].includes(refused.response.status));
        assert.deepEqual((await client.GET(saved)).data?.items, []);
        await as('teacher-a');
        assert.deepEqual((await client.GET(saved)).data?.items, [
          { id: kept.data?.id, body: 'Show your working' },
        ]);
        const own = {
          params: { path: { commentId: kept.data?.id ?? '' } },
        };
        api.credentials.replace('');
        assert.equal((await client.GET(saved)).response.status, 401);
        assert.equal(
          (await client.DELETE('/api/v1/me/saved-comments/{commentId}', own))
            .response.status,
          401,
        );
        await as('teacher-a');
        assert.equal((await client.GET(saved)).data?.items.length, 1);
        await client.DELETE('/api/v1/me/saved-comments/{commentId}', {
          params: { path: { commentId: kept.data?.id ?? '' } },
        });
        assert.deepEqual((await client.GET(saved)).data?.items, []);
      });
    } finally {
      await api.close();
    }
  },
);
