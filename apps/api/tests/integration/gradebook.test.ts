import assert from 'node:assert/strict';
import test from 'node:test';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

const HARBOR = 'f1000000-0000-4000-8000-000000000001';
const PROGRAM = 'f1000000-0000-4000-8000-000000000008';
const OTHER_PROGRAM = 'f1000000-0000-4000-8000-000000000009';
const WRITING = 'f1000000-0000-4000-8000-000000000030';
const ADA = 'f1000000-0000-4000-8000-000000000020';
const ADA_WRITING = 'f1000000-0000-4000-8000-000000000035';
const HOUR = 60 * 60 * 1000;

function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * HOUR).toISOString();
}

void test(
  'A teacher grades work done offline and gives a noncredit class result',
  disposableRun,
  async (context) => {
    const api = await startDisposableApi({
      database: 'becomuna_test_gradebook_api',
    });
    const { client } = api;
    const classPath = { params: { path: { classId: WRITING } } };
    const items = '/api/v1/classes/{classId}/gradebook-items' as const;
    const results =
      '/api/v1/classes/{classId}/gradebook-items/{itemId}/results' as const;
    const setup = '/api/v1/classes/{classId}/class-result' as const;
    const current =
      '/api/v1/learners/{learnerId}/classes/{classId}/current-grade' as const;
    const learnerPath = {
      params: { path: { learnerId: ADA, classId: WRITING } },
    };
    const as = async (subject: string) => {
      await api.signIn(subject);
      api.selectOrganization(HARBOR);
    };
    const paper = {
      title: 'Paper test',
      category: 'offline_work' as const,
      maxPoints: '50',
      countsAt: hoursAgo(3),
      idempotencyKey: 'gradebook-paper-test',
    };
    let paperId = '';
    let talkId = '';

    try {
      await context.test('a teacher adds offline work once', async () => {
        await as('teacher-a');
        const created = await client.POST(items, { ...classPath, body: paper });
        assert.equal(
          created.response.status,
          200,
          JSON.stringify(created.error),
        );
        paperId = created.data?.itemId ?? '';
        const repeat = await client.POST(items, { ...classPath, body: paper });
        assert.equal(repeat.data?.itemId, paperId);
        const changed = await client.POST(items, {
          ...classPath,
          body: { ...paper, maxPoints: '60' },
        });
        assert.equal(changed.response.status, 409);
        const talk = await client.POST(items, {
          ...classPath,
          body: {
            ...paper,
            title: 'Talk',
            category: 'presentation',
            idempotencyKey: 'gradebook-talk',
          },
        });
        talkId = talk.data?.itemId ?? '';
        const listed = await client.GET(items, classPath);
        const row = listed.data?.items.find((item) => item.id === paperId);
        assert.equal(row?.source, 'manual');
        assert.equal(row?.learnerCount, 1);
        assert.equal(row?.recordedCount, 0);
      });

      const record = (
        itemId: string,
        key: string,
        expectedHead: number,
        result: {
          disposition: 'scored' | 'missing' | 'excused' | 'ungraded';
          points?: string;
          reason?: string;
          release?: boolean;
        },
      ) =>
        client.POST(results, {
          params: { path: { classId: WRITING, itemId } },
          body: {
            classEnrollmentId: ADA_WRITING,
            expectedHead,
            idempotencyKey: key,
            ...result,
          },
        });

      await context.test('the learner sees released work only', async () => {
        const scored = await record(paperId, 'paper-first-score', 0, {
          disposition: 'scored',
          points: '30',
        });
        assert.equal(scored.response.status, 200, JSON.stringify(scored.error));
        const staff = await client.GET(
          '/api/v1/classes/{classId}/current-grades',
          classPath,
        );
        assert.equal(staff.data?.items[0]?.percentage, '60.00');
        assert.equal(staff.data?.items[0]?.waitingCount, 1);
        const tooMany = await record(paperId, 'paper-too-many', 1, {
          disposition: 'scored',
          points: '51',
          reason: 'Recount',
        });
        assert.equal(tooMany.response.status, 422);

        await as('learner-a');
        const hidden = await client.GET(current, learnerPath);
        assert.equal(hidden.response.status, 200);
        assert.equal(hidden.data?.percentage, null);

        await as('teacher-a');
        const stale = await record(paperId, 'paper-stale', 0, {
          disposition: 'scored',
          points: '40',
          reason: 'Recount',
        });
        assert.equal(stale.response.status, 409);
        const corrected = await record(paperId, 'paper-corrected', 1, {
          disposition: 'scored',
          points: '40',
          reason: 'Recount',
          release: true,
        });
        assert.equal(corrected.data?.expectedHead, 2);
        const noReason = await record(talkId, 'talk-no-reason', 0, {
          disposition: 'excused',
        });
        assert.equal(noReason.response.status, 422);

        await as('learner-a');
        const shown = await client.GET(current, learnerPath);
        assert.equal(shown.data?.percentage, '80.00');
        assert.equal(Number(shown.data?.earnedPoints), 40);
        assert.equal(shown.data?.finalLabel, null);
      });

      await context.test('other people are refused', async () => {
        await as('learner-a');
        const learnerWrite = await record(paperId, 'learner-writes', 2, {
          disposition: 'scored',
          points: '50',
          reason: 'Mine',
        });
        assert.ok([403, 404].includes(learnerWrite.response.status));
        const learnerRead = await client.GET(items, classPath);
        assert.ok([403, 404].includes(learnerRead.response.status));
        for (const subject of ['learner-b', 'teacher-b', 'outsider']) {
          await api.signIn(subject);
          for (const denied of [
            await client.GET(current, learnerPath),
            await client.GET(items, classPath),
            await client.GET(setup, classPath),
          ]) {
            assert.ok(
              [403, 404].includes(denied.response.status),
              `${subject} received ${denied.response.status}`,
            );
          }
        }
      });

      await context.test('the organization sets the defaults', async () => {
        const defaults =
          '/api/v1/organizations/{organizationId}/gradebook-defaults' as const;
        const path = { params: { path: { organizationId: HARBOR } } };
        await as('teacher-a');
        const denied = await client.POST(defaults, {
          ...path,
          body: {
            settings: { missing: 'zero' },
            locked: true,
            expectedRevision: 0,
            idempotencyKey: 'teacher-defaults',
          },
        });
        assert.ok([403, 404].includes(denied.response.status));
        await as('staff-a');
        const before = await client.GET(defaults, path);
        assert.equal(before.data?.revision, 0);
        assert.equal(before.data?.settings.missing, 'block');
        const saved = await client.POST(defaults, {
          ...path,
          body: {
            settings: { missing: 'percent', missingPercent: 50 },
            locked: false,
            expectedRevision: 0,
            idempotencyKey: 'harbor-defaults',
          },
        });
        assert.equal(saved.data?.revision, 1, JSON.stringify(saved.error));
        const stale = await client.POST(defaults, {
          ...path,
          body: {
            settings: { missing: 'zero' },
            locked: false,
            expectedRevision: 0,
            idempotencyKey: 'harbor-defaults-stale',
          },
        });
        assert.equal(stale.response.status, 409);
      });

      await context.test('a program may set its own rules', async () => {
        const defaults =
          '/api/v1/organizations/{organizationId}/programs/{programId}/gradebook-defaults' as const;
        const path = {
          params: { path: { organizationId: HARBOR, programId: PROGRAM } },
        };
        const save = (
          expectedRevision: number,
          key: string,
          body: { settings?: { missing: 'zero' }; locked: boolean },
        ) =>
          client.POST(defaults, {
            ...path,
            body: { ...body, expectedRevision, idempotencyKey: key },
          });
        const forClass = async () => {
          await as('teacher-a');
          const read = await client.GET(setup, classPath);
          return read.data;
        };
        await as('teacher-a');
        const denied = await save(0, 'teacher-program', { locked: false });
        assert.ok([403, 404].includes(denied.response.status));
        await as('staff-a');
        const elsewhere = await client.GET(defaults, {
          params: {
            path: { organizationId: HARBOR, programId: OTHER_PROGRAM },
          },
        });
        assert.ok([403, 404].includes(elsewhere.response.status));
        const before = await client.GET(defaults, path);
        assert.equal(before.data?.source, 'organization');
        assert.equal(before.data?.settings.missingPercent, 50);
        const own = await save(0, 'program-own', {
          settings: { missing: 'zero' },
          locked: true,
        });
        assert.equal(own.data?.revision, 1, JSON.stringify(own.error));
        const locked = await forClass();
        assert.equal(locked?.defaultSettings.missing, 'zero');
        assert.equal(locked?.defaultsLocked, true);
        await as('staff-a');
        const lockWithoutRules = await save(1, 'program-empty-lock', {
          locked: true,
        });
        assert.equal(lockWithoutRules.response.status, 422);
        const cleared = await save(1, 'program-cleared', { locked: false });
        assert.equal(cleared.data?.revision, 2, JSON.stringify(cleared.error));
        const followed = await forClass();
        assert.equal(followed?.defaultSettings.missingPercent, 50);
        assert.equal(followed?.defaultsLocked, false);
      });

      await context.test('a class of scores is saved together', async () => {
        const grid = '/api/v1/classes/{classId}/gradebook-scores' as const;
        await as('teacher-a');
        const ids: string[] = [];
        // Future work, so that it stays outside the class result below.
        for (const name of ['Reading', 'Spelling']) {
          const created = await client.POST(items, {
            ...classPath,
            body: {
              ...paper,
              title: name,
              maxPoints: '10',
              countsAt: hoursAgo(-24),
              idempotencyKey: `grid-${name}`,
            },
          });
          ids.push(created.data?.itemId ?? '');
        }
        const save = (key: string, points: string[], heads: number[]) =>
          client.POST(grid, {
            ...classPath,
            body: {
              scores: ids.map((itemId, index) => ({
                itemId,
                classEnrollmentId: ADA_WRITING,
                points: points[index] ?? '',
                expectedHead: heads[index] ?? 0,
              })),
              idempotencyKey: key,
              ...(heads[0] ? { reason: 'Recount' } : {}),
            },
          });
        const latest = async () =>
          Promise.all(
            ids.map(async (itemId) => {
              const read = await client.GET(results, {
                params: { path: { classId: WRITING, itemId } },
              });
              const row = read.data?.items[0];
              return [row?.expectedHead, row && Number(row.points)];
            }),
          );
        const tooHigh = await save('grid-too-high', ['8', '11'], [0, 0]);
        assert.equal(tooHigh.response.status, 422);
        assert.deepEqual(await latest(), [
          [0, 0],
          [0, 0],
        ]);
        const saved = await save('grid-saved', ['8', '0'], [0, 0]);
        assert.equal(saved.data?.recordedCount, 2, JSON.stringify(saved.error));
        const repeat = await save('grid-saved', ['8', '0'], [0, 0]);
        assert.equal(repeat.data?.recordedCount, 2);
        assert.deepEqual(await latest(), [
          [1, 8],
          [1, 0],
        ]);
        const partlyStale = await save('grid-stale', ['9', '9'], [1, 0]);
        assert.equal(partlyStale.response.status, 409);
        assert.deepEqual(await latest(), [
          [1, 8],
          [1, 0],
        ]);
        await as('learner-a');
        const learner = await save('grid-learner', ['10', '10'], [1, 1]);
        assert.ok([403, 404].includes(learner.response.status));
      });

      await context.test('the class result reaches the learner', async () => {
        await as('teacher-a');
        const before = await client.GET(setup, classPath);
        assert.equal(before.response.status, 200, JSON.stringify(before.error));
        assert.equal(before.data?.checkpointId, null);
        assert.equal(before.data?.defaultSettings.missingPercent, 50);
        const body = {
          title: 'Course result',
          bands: [
            { label: 'Pass', minPercent: 70 },
            { label: 'Not yet', minPercent: 0 },
          ],
          startsAt: hoursAgo(24 * 30),
          endsAt: hoursAgo(1),
          idempotencyKey: 'writing-class-result',
        };
        const configured = await client.POST(setup, { ...classPath, body });
        assert.equal(
          configured.response.status,
          200,
          JSON.stringify(configured.error),
        );
        const checkpointId = configured.data?.checkpointId ?? '';
        const readback = await client.GET(setup, classPath);
        assert.equal(readback.data?.checkpointId, checkpointId);
        assert.equal(readback.data?.settings?.missing, 'percent');

        // One command sets when work is missing, how it counts and whether it
        // is recorded; if any part is refused, none of it is kept.
        const rule = '/api/v1/classes/{classId}/missing-work-rule' as const;
        const combined = (key: string, afterHours: number, missing: 'zero') =>
          client.POST(setup, {
            ...classPath,
            body: {
              ...body,
              settings: { missing, missingGraceDays: 2 },
              recordMissing: { active: true, afterHours },
              idempotencyKey: key,
            },
          });
        const refused = await client.POST(setup, {
          ...classPath,
          body: {
            ...body,
            endsAt: hoursAgo(24 * 31),
            recordMissing: { active: true, afterHours: 48 },
            idempotencyKey: 'writing-missing-refused',
          },
        });
        assert.equal(refused.response.status, 422);
        assert.equal((await client.GET(rule, classPath)).data?.active, false);
        const both = await combined('writing-missing-both', 48, 'zero');
        assert.equal(both.response.status, 200, JSON.stringify(both.error));
        const recording = await client.GET(rule, classPath);
        assert.equal(recording.data?.active, true);
        assert.equal(recording.data?.afterHours, 48);
        const counting = await client.GET(setup, classPath);
        assert.equal(counting.data?.checkpointId, checkpointId);
        assert.equal(counting.data?.settings?.missing, 'zero');
        assert.equal(counting.data?.settings?.missingGraceDays, 2);
        const restored = await client.POST(setup, {
          ...classPath,
          body: { ...body, idempotencyKey: 'writing-class-result-restored' },
        });
        assert.equal(restored.response.status, 200);
        // Leaving recording out keeps the teacher's choice.
        assert.equal((await client.GET(rule, classPath)).data?.active, true);

        const checkpoint = {
          params: { path: { classId: WRITING, checkpointId } },
        };
        const preview =
          '/api/v1/classes/{classId}/teacher-grade-checkpoints/{checkpointId}/preview' as const;
        const blocked = await client.GET(preview, checkpoint);
        assert.equal(blocked.data?.items[0]?.state, 'blocked');
        assert.deepEqual(
          blocked.data?.items[0]?.blockers.map((blocker) => blocker.title),
          ['Talk'],
        );
        const excused = await record(talkId, 'talk-excused', 0, {
          disposition: 'excused',
          reason: 'Family emergency',
        });
        assert.equal(
          excused.response.status,
          200,
          JSON.stringify(excused.error),
        );
        const ready = await client.GET(preview, checkpoint);
        const row = ready.data?.items[0];
        assert.equal(row?.state, 'ready', JSON.stringify(row));
        const finalized = await client.POST(
          '/api/v1/classes/{classId}/teacher-grade-checkpoints/{checkpointId}/finalization',
          {
            ...checkpoint,
            body: {
              rows: [
                {
                  enrollmentId: ADA_WRITING,
                  previewToken: row?.previewToken ?? '',
                },
              ],
              idempotencyKey: 'writing-finalize',
            },
          },
        );
        assert.equal(
          finalized.response.status,
          200,
          JSON.stringify(finalized.error),
        );
        const changed = await client.POST(setup, {
          ...classPath,
          body: {
            ...body,
            settings: { missing: 'zero' },
            idempotencyKey: 'writing-class-result-late',
          },
        });
        assert.ok([409, 422].includes(changed.response.status));

        for (const subject of ['learner-a', 'teacher-a']) {
          await as(subject);
          if (subject === 'learner-a') {
            const final = await client.GET(current, learnerPath);
            assert.equal(final.data?.finalLabel, 'Pass');
            assert.equal(Number(final.data?.finalPercentage), 80);
            assert.ok(final.data?.finalizedAt);
            const own = await client.GET(
              '/api/v1/classes/{classId}/gradebook',
              classPath,
            );
            const family = await client.GET(
              '/api/v1/learners/{learnerId}/classes/{classId}/gradebook',
              learnerPath,
            );
            for (const read of [own, family]) {
              const talk = read.data?.items.find(
                (item) => item.itemId === talkId,
              );
              assert.equal(talk?.disposition, 'excused');
              assert.equal(talk?.points, null);
              // The teacher's reason is not the family's to read.
              assert.ok(!JSON.stringify(read.data).includes('emergency'));
            }
          } else {
            const staff = await client.GET(
              '/api/v1/classes/{classId}/current-grades',
              classPath,
            );
            assert.equal(staff.data?.items[0]?.finalLabel, 'Pass');
          }
        }
      });

      await context.test('a learner asks for a grade review', async () => {
        const sendReview = (idempotencyKey: string, itemId?: string) =>
          client.POST('/api/v1/learners/{learnerId}/grade-review-requests', {
            params: { path: { learnerId: ADA } },
            body: {
              classId: WRITING,
              ...(itemId ? { itemId } : {}),
              message: 'Question 3 was not counted.',
              idempotencyKey,
            },
          });
        const list = async () =>
          (
            await client.GET('/api/v1/learner-requests', {
              params: { query: { classId: WRITING } },
            })
          ).data?.items ?? [];
        const answer = (requestId: string, reply = 'You were right.') =>
          client.POST('/api/v1/learner-requests/{requestId}/answer', {
            params: { path: { requestId } },
            body: { outcome: 'changed', reply },
          });
        await as('learner-a');
        const sent = await sendReview('review-paper', paperId);
        assert.equal(sent.response.status, 200, JSON.stringify(sent.error));
        const requestId = sent.data?.requestId ?? '';
        assert.deepEqual(
          (await sendReview('review-paper', paperId)).data,
          sent.data,
        );
        // One open request for each grade; the class grade is its own.
        assert.equal(
          (await sendReview('review-again', paperId)).response.status,
          409,
        );
        const whole = await sendReview('review-class');
        assert.equal(whole.response.status, 200);
        const taken = await client.POST(
          '/api/v1/learner-requests/{requestId}/withdrawal',
          { params: { path: { requestId: whole.data?.requestId ?? '' } } },
        );
        assert.equal(taken.response.status, 200);
        assert.equal((await answer(requestId)).response.status, 404);
        assert.deepEqual(
          (await list()).map((item) => [item.state, item.mayAnswer]),
          [
            ['open', false],
            ['withdrawn', false],
          ],
        );
        // Someone in another organization neither sends, sees nor answers.
        await api.signIn('outsider');
        api.selectOrganization(undefined);
        assert.equal(
          (await sendReview('review-outsider', paperId)).response.status,
          404,
        );
        assert.deepEqual(await list(), []);
        assert.equal((await answer(requestId)).response.status, 404);

        await as('teacher-a');
        assert.equal(
          (await sendReview('review-teacher', paperId)).response.status,
          404,
        );
        assert.equal((await list())[0]?.itemTitle, 'Paper test');
        assert.equal((await list())[0]?.mayAnswer, true);
        const answered = await answer(requestId);
        assert.equal(
          answered.response.status,
          200,
          JSON.stringify(answered.error),
        );
        assert.equal((await answer(requestId)).response.status, 200);
        assert.equal((await answer(requestId, 'No.')).response.status, 422);
        await as('learner-a');
        assert.equal(
          (await list()).find((item) => item.requestId === requestId)?.reply,
          'You were right.',
        );
      });
    } finally {
      await api.close();
    }
  },
);

void test(
  'A teacher weights categories, drops the lowest score and places work',
  disposableRun,
  async (context) => {
    const api = await startDisposableApi({
      database: 'becomuna_test_grade_categories_api',
    });
    const { client } = api;
    const classPath = { params: { path: { classId: WRITING } } };
    const items = '/api/v1/classes/{classId}/gradebook-items' as const;
    const setup = '/api/v1/classes/{classId}/class-result' as const;
    const category =
      '/api/v1/classes/{classId}/gradebook-items/{itemId}/category' as const;
    const current =
      '/api/v1/learners/{learnerId}/classes/{classId}/current-grade' as const;
    const as = async (subject: string) => {
      await api.signIn(subject);
      api.selectOrganization(HARBOR);
    };
    const ids = new Map<string, string>();
    const startsAt = hoursAgo(24 * 30);
    const endsAt = hoursAgo(1);
    const add = async (
      title: string,
      maxPoints: string,
      more: {
        category: 'offline_work' | 'participation';
        gradeCategory?: string;
      },
    ) => {
      const created = await client.POST(items, {
        ...classPath,
        body: {
          title,
          maxPoints,
          countsAt: hoursAgo(3),
          idempotencyKey: `categories-${title}`,
          ...more,
        },
      });
      ids.set(title, created.data?.itemId ?? '');
      return created;
    };
    const score = async (points: Record<string, string>) => {
      const saved = await client.POST(
        '/api/v1/classes/{classId}/gradebook-scores',
        {
          ...classPath,
          body: {
            scores: Object.entries(points).map(([title, value]) => ({
              itemId: ids.get(title) ?? '',
              classEnrollmentId: ADA_WRITING,
              points: value,
              expectedHead: 0,
            })),
            release: true,
            idempotencyKey: `categories-scores-${Object.keys(points).join('-')}`,
          },
        },
      );
      assert.equal(saved.response.status, 200, JSON.stringify(saved.error));
    };
    const configure = (
      key: string,
      settings: {
        method: 'total_points' | 'weighted_categories';
        categories?: {
          key: string;
          name: string;
          weight?: number;
          dropLowest?: number;
          kinds?: 'offline_work'[];
        }[];
      },
    ) =>
      client.POST(setup, {
        ...classPath,
        body: {
          title: 'Course result',
          bands: [
            { label: 'Pass', minPercent: 70 },
            { label: 'Not yet', minPercent: 0 },
          ],
          startsAt,
          endsAt,
          settings,
          idempotencyKey: key,
        },
      });
    const homework = {
      key: 'homework',
      name: 'Homework',
      weight: 40,
      dropLowest: 1,
      kinds: ['offline_work' as const],
    };
    const weighted = {
      method: 'weighted_categories' as const,
      categories: [homework, { key: 'tests', name: 'Tests', weight: 60 }],
    };
    const learnerGrade = async () => {
      const read = await client.GET(current, {
        params: { path: { learnerId: ADA, classId: WRITING } },
      });
      assert.equal(read.response.status, 200, JSON.stringify(read.error));
      return read.data;
    };

    try {
      await context.test('weights are checked and read back', async () => {
        await as('teacher-a');
        const short = await configure('categories-short', {
          ...weighted,
          categories: [homework],
        });
        assert.equal(short.response.status, 422);
        const saved = await configure('categories-weighted', weighted);
        assert.equal(saved.response.status, 200, JSON.stringify(saved.error));
        const repeat = await configure('categories-weighted', weighted);
        assert.equal(repeat.response.status, 200, JSON.stringify(repeat.error));
        assert.equal(repeat.data?.checkpointId, saved.data?.checkpointId);
        const changed = await configure('categories-weighted', {
          method: 'total_points',
        });
        assert.equal(changed.response.status, 409);
        const read = await client.GET(setup, classPath);
        assert.equal(read.data?.settings?.method, 'weighted_categories');
        assert.deepEqual(read.data?.settings?.categories, [
          homework,
          {
            key: 'tests',
            name: 'Tests',
            weight: 60,
            dropLowest: 0,
            kinds: [],
          },
        ]);
        assert.deepEqual(read.data?.defaultSettings.categories, []);
      });

      await context.test('the lowest score is dropped', async () => {
        await add('One', '10', { category: 'offline_work' });
        await add('Two', '10', { category: 'offline_work' });
        await add('Midterm', '50', {
          category: 'offline_work',
          gradeCategory: 'tests',
        });
        await add('Debate', '20', { category: 'participation' });
        const unknown = await add('Lab', '20', {
          category: 'offline_work',
          gradeCategory: 'labs',
        });
        assert.equal(unknown.response.status, 422);
        await score({ One: '9', Two: '2', Midterm: '40', Debate: '10' });
        await as('learner-a');
        const grade = await learnerGrade();
        // 40% of 9/10 and 60% of 40/50. The debate has no category yet.
        assert.equal(grade?.percentage, '84.00');
        assert.equal(grade?.label, 'Pass');
        assert.deepEqual(grade?.breakdown?.uncategorized, ['Debate']);
        assert.deepEqual(
          grade?.breakdown?.categories.map((row) => [
            row.name,
            Number(row.percentage),
            row.dropped,
          ]),
          [
            ['Homework', 90, ['Two']],
            ['Tests', 80, []],
          ],
        );
      });

      await context.test('only the teacher places work', async () => {
        const place = (title: string, key: string) =>
          client.PUT(category, {
            params: {
              path: { classId: WRITING, itemId: ids.get(title) ?? '' },
            },
            body: { category: key },
          });
        const denied = await place('Debate', 'tests');
        assert.ok([403, 404].includes(denied.response.status));
        await api.signIn('teacher-b');
        const stranger = await place('Debate', 'tests');
        assert.ok([403, 404].includes(stranger.response.status));
        await as('teacher-a');
        assert.equal((await place('Debate', 'labs')).response.status, 422);
        const moved = await place('Debate', 'tests');
        assert.equal(
          moved.data?.category,
          'tests',
          JSON.stringify(moved.error),
        );
        const listed = await client.GET(items, classPath);
        assert.deepEqual(
          listed.data?.items
            .filter((row) => ids.get(row.title) === row.id)
            .map((row) => `${row.title}:${row.gradeCategory}`)
            .sort(),
          ['Debate:tests', 'Midterm:tests', 'One:homework', 'Two:homework'],
        );
        const staff = await client.GET(
          '/api/v1/classes/{classId}/current-grades',
          classPath,
        );
        // Tests are now 50 of 70.
        assert.equal(staff.data?.items[0]?.percentage, '78.86');
        assert.deepEqual(staff.data?.items[0]?.breakdown?.uncategorized, []);
      });

      await context.test('extra credit only adds points', async () => {
        const mark = (extraCredit: boolean) =>
          client.PUT(
            '/api/v1/classes/{classId}/gradebook-items/{itemId}/extra-credit',
            {
              params: {
                path: { classId: WRITING, itemId: ids.get('Debate') ?? '' },
              },
              body: { extraCredit },
            },
          );
        const marked = await mark(true);
        assert.equal(
          marked.data?.extraCredit,
          true,
          JSON.stringify(marked.error),
        );
        const listed = await client.GET(items, classPath);
        assert.deepEqual(
          listed.data?.items
            .filter((row) => row.extraCredit)
            .map((row) => row.title),
          ['Debate'],
        );
        await as('learner-a');
        // The debate's 10 points join the midterm's 40 of 50.
        assert.equal((await learnerGrade())?.percentage, '96.00');
        const released = await client.GET(
          '/api/v1/learners/{learnerId}/classes/{classId}/gradebook',
          { params: { path: { learnerId: ADA, classId: WRITING } } },
        );
        assert.equal(
          released.data?.items.find((row) => row.title === 'Debate')
            ?.extraCredit,
          true,
        );
        const denied = await mark(false);
        assert.ok([403, 404].includes(denied.response.status));
        await as('teacher-a');
        assert.equal((await mark(false)).data?.extraCredit, false);
      });

      await context.test('the final grade follows the categories', async () => {
        const read = await client.GET(setup, classPath);
        const preview = await client.GET(
          '/api/v1/classes/{classId}/teacher-grade-checkpoints/{checkpointId}/preview',
          {
            params: {
              path: {
                classId: WRITING,
                checkpointId: read.data?.checkpointId ?? '',
              },
            },
          },
        );
        const row = preview.data?.items[0];
        assert.equal(row?.state, 'ready', JSON.stringify(row));
        assert.equal(
          Math.round(Number(row?.result?.['percentage']) * 100),
          7886,
        );
        const finalized = await client.POST(
          '/api/v1/classes/{classId}/teacher-grade-checkpoints/{checkpointId}/finalization',
          {
            params: {
              path: {
                classId: WRITING,
                checkpointId: read.data?.checkpointId ?? '',
              },
            },
            body: {
              rows: [
                {
                  enrollmentId: ADA_WRITING,
                  previewToken: row?.previewToken ?? '',
                },
              ],
              idempotencyKey: 'categories-finalize',
            },
          },
        );
        assert.equal(
          finalized.response.status,
          200,
          JSON.stringify(finalized.error),
        );
        await as('learner-a');
        const grade = await learnerGrade();
        assert.equal(grade?.finalLabel, 'Pass');
        assert.equal(Math.round(Number(grade?.finalPercentage) * 100), 7886);
      });
    } finally {
      await api.close();
    }
  },
);

void test(
  'A teacher scores work on a rubric the learner can read',
  disposableRun,
  async (context) => {
    const api = await startDisposableApi({
      database: 'becomuna_test_grade_rubrics_api',
    });
    const { client } = api;
    const rubrics = '/api/v1/classes/{classId}/rubrics' as const;
    const rubric =
      '/api/v1/classes/{classId}/gradebook-items/{itemId}/rubric' as const;
    const rubricScores =
      '/api/v1/classes/{classId}/gradebook-items/{itemId}/rubric-scores' as const;
    const results =
      '/api/v1/classes/{classId}/gradebook-items/{itemId}/results' as const;
    const learnerRubrics =
      '/api/v1/learners/{learnerId}/classes/{classId}/rubrics' as const;
    const classPath = { params: { path: { classId: WRITING } } };
    const learnerPath = {
      params: { path: { learnerId: ADA, classId: WRITING } },
    };
    const as = async (subject: string) => {
      await api.signIn(subject);
      api.selectOrganization(HARBOR);
    };
    let itemId = '';
    let criteria: { id: string; title: string }[] = [];
    const itemPath = () => ({ params: { path: { classId: WRITING, itemId } } });
    const set = (
      key: string,
      list: { title: string; description?: string; points: string }[],
    ) =>
      client.PUT(rubric, {
        ...itemPath(),
        body: { criteria: list, idempotencyKey: key },
      });
    const score = (
      key: string,
      points: string,
      scores: string[] | undefined,
      more: { expectedHead?: number; reason?: string } = {},
    ) =>
      client.POST(results, {
        ...itemPath(),
        body: {
          classEnrollmentId: ADA_WRITING,
          disposition: 'scored',
          points,
          release: true,
          expectedHead: 0,
          idempotencyKey: key,
          ...(scores
            ? {
                rubricScores: scores.map((value, index) => ({
                  criterionId: criteria[index]?.id ?? '',
                  points: value,
                  ...(index ? {} : { feedback: 'Clear' }),
                })),
              }
            : {}),
          ...more,
        },
      });
    const two = [
      { title: 'Content', description: 'A clear main point', points: '12' },
      { title: 'Delivery', points: '8' },
    ];

    try {
      await as('teacher-a');
      const created = await client.POST(
        '/api/v1/classes/{classId}/gradebook-items',
        {
          ...classPath,
          body: {
            title: 'Talk',
            category: 'presentation',
            maxPoints: '20',
            countsAt: hoursAgo(3),
            idempotencyKey: 'rubric-talk',
          },
        },
      );
      itemId = created.data?.itemId ?? '';

      await context.test('criteria add up to the work', async () => {
        assert.equal(
          (await set('rubric-short', two.slice(0, 1))).response.status,
          422,
        );
        const saved = await set('rubric-one', two);
        assert.equal(saved.response.status, 200, JSON.stringify(saved.error));
        const repeat = await set('rubric-one', two);
        assert.equal(repeat.data?.versionId, saved.data?.versionId);
        const changed = await set('rubric-one', [
          { title: 'All', points: '20' },
        ]);
        assert.equal(changed.response.status, 409);
        const read = await client.GET(rubrics, classPath);
        const row = read.data?.items.find((item) => item.itemId === itemId);
        assert.deepEqual(
          row?.criteria.map(({ title, points }) => [title, points]),
          [
            ['Content', '12'],
            ['Delivery', '8'],
          ],
        );
        criteria = row?.criteria ?? [];
      });

      await context.test('a grade and its criteria are one save', async () => {
        // The grade is refused with its criteria, so nothing is recorded.
        const wrong = await score('rubric-wrong', '16', ['10', '5']);
        assert.equal(wrong.response.status, 422);
        const saved = await score('rubric-score', '16.5', ['10', '6.5']);
        assert.equal(saved.response.status, 200, JSON.stringify(saved.error));
        const repeat = await score('rubric-score', '16.5', ['10', '6.5']);
        assert.equal(repeat.data?.revisionId, saved.data?.revisionId);
        const changed = await score('rubric-score', '16.5', ['9', '7.5']);
        assert.equal(changed.response.status, 409);
        const staff = await client.GET(rubricScores, itemPath());
        assert.deepEqual(
          staff.data?.items[0]?.scores.map(({ points, feedback }) => [
            points,
            feedback,
          ]),
          [
            ['10', 'Clear'],
            ['6.5', null],
          ],
        );
      });

      await context.test('the learner reads their own', async () => {
        assert.equal(
          (await set('rubric-two', [{ title: 'Overall', points: '20' }]))
            .response.status,
          200,
        );
        await as('learner-a');
        const read = await client.GET(learnerRubrics, learnerPath);
        const row = read.data?.items.find((item) => item.itemId === itemId);
        assert.deepEqual(
          [row?.criteria[0]?.title, row?.scores?.[0]?.points],
          ['Content', '10'],
        );
        for (const refused of [
          await client.GET(rubrics, classPath),
          await client.GET(rubricScores, itemPath()),
          await set('rubric-learner', two),
        ])
          assert.ok([403, 404].includes(refused.response.status));
        await api.signIn('teacher-b');
        const stranger = await client.GET(learnerRubrics, learnerPath);
        assert.ok([403, 404].includes(stranger.response.status));
      });

      await context.test('criteria cannot be added afterwards', async () => {
        await as('teacher-a');
        const correction = { expectedHead: 1, reason: 'Recount' };
        const plain = await score('rubric-plain', '18', undefined, correction);
        assert.equal(plain.response.status, 200, JSON.stringify(plain.error));
        const read = await client.GET(rubrics, classPath);
        criteria =
          read.data?.items.find((item) => item.itemId === itemId)?.criteria ??
          [];
        const late = await score('rubric-plain', '18', ['18'], correction);
        assert.equal(late.response.status, 409);
        const removed = await set('rubric-none', []);
        assert.equal(removed.data?.versionId, null);
      });
    } finally {
      await api.close();
    }
  },
);
