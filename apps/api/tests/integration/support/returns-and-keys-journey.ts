import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import type { createBecomunaClient } from '../../../../../packages/sdk/src/index.js';
import type { replaceGuardianAuthority } from './builders.js';
import type { DisposableApi } from './disposable-api.js';
import { runScheduledReminders } from './reminder-pass.js';

/**
 * Keyed scoring, returned and late work, automatic missing work and what a
 * guardian sees assigned, inside the WS-04 Class. Due times pass by waiting.
 */
export async function exerciseReturnsAndKeys({
  client,
  school,
  teacher,
  learner,
  guardian,
  guardianCovers,
  offboardTeacher,
  reappointTeacher,
  database,
  ids,
}: {
  client: ReturnType<typeof createBecomunaClient>;
  school: () => void;
  teacher: () => void;
  learner: () => void;
  guardian: () => void;
  /** The school replaces what the guardian may do for the learner. */
  guardianCovers: (
    scope: Parameters<typeof replaceGuardianAuthority>[1]['scope'],
  ) => Promise<void>;
  offboardTeacher: () => Promise<void>;
  /** Brings the teacher back and returns their new role assignment. */
  reappointTeacher: () => Promise<string>;
  database: DisposableApi['database'];
  ids: {
    classId: string;
    enrollmentId: string;
    learnerId: string;
    teacherId: string;
    ownerId: string;
    bankId: string;
  };
}): Promise<void> {
  const { classId } = ids;
  const inHours = (hours: number) =>
    new Date(Date.now() + hours * 3_600_000).toISOString();

  // --- Returned and late work -------------------------------------------
  const assign = async (title: string) => {
    const created = await client.POST('/api/v1/classes/{classId}/assignments', {
      params: { path: { classId } },
      body: {
        title,
        instructions: `Do ${title}.`,
        dueAt: inHours(1),
        idempotencyKey: `create-${title}`,
      },
    });
    assert.equal(created.response.status, 201, JSON.stringify(created.error));
    const { assignmentId, revisionId } = created.data!;
    const published = await client.POST(
      '/api/v1/assignments/{assignmentId}/publish',
      {
        params: { path: { assignmentId } },
        body: {
          revisionId,
          maxPoints: '10',
          recipientEnrollmentIds: [ids.enrollmentId],
          idempotencyKey: `publish-${title}`,
        },
      },
    );
    assert.equal(published.response.status, 200);
    const evaluationId = database.read(
      `SELECT e.id FROM evaluations e JOIN gradebook_items i ON i.id=e.item_id
        WHERE i.assignment_id='${assignmentId}' AND e.class_enrollment_id='${ids.enrollmentId}'`,
    );
    return { assignmentId, evaluationId };
  };
  /** The teacher brings the due time of all this work forward, and it passes. */
  const passDue = async (...works: Awaited<ReturnType<typeof assign>>[]) => {
    teacher();
    const listed = await client.GET(
      '/api/v1/classes/{classId}/staff-assignments',
      { params: { path: { classId } } },
    );
    const dueAt = new Date(Date.now() + 2_000).toISOString();
    for (const { assignmentId } of works) {
      const row = listed.data?.items.find(
        (item) => item.assignmentId === assignmentId,
      );
      assert.ok(row?.maxPoints);
      const corrected = await client.PUT(
        '/api/v1/classes/{classId}/assignments/{assignmentId}/correction',
        {
          params: { path: { classId, assignmentId } },
          body: {
            expectedRevision: row.revision,
            title: row.title,
            instructions: row.instructions,
            dueAt,
            maxPoints: row.maxPoints,
            forEveryone: row.forEveryone,
            idempotencyKey: `due-soon-${assignmentId}`,
          },
        },
      );
      assert.equal(
        corrected.response.status,
        200,
        JSON.stringify(corrected.error),
      );
    }
    await setTimeout(Math.max(0, Date.parse(dueAt) - Date.now()) + 50);
  };
  const submit = (assignmentId: string, words: string) =>
    client.POST('/api/v1/assignments/{assignmentId}/submissions', {
      params: { path: { assignmentId } },
      body: {
        response: { text: words },
        idempotencyKey: `submit-${words.replaceAll(' ', '-')}`,
      },
    });
  const reopen = (
    evaluationId: string,
    submissionId: string | undefined,
    idempotencyKey: string,
    submitBy: string,
    note = 'Add a source.',
  ) =>
    client.POST(
      '/api/v1/classes/{classId}/evaluations/{evaluationId}/reopenings',
      {
        params: { path: { classId, evaluationId } },
        body: {
          ...(submissionId ? { submissionId } : {}),
          note,
          submitBy,
          idempotencyKey,
        },
      },
    );
  const myWork = async (assignmentId: string) =>
    (
      await client.GET('/api/v1/assignments/{assignmentId}/my-work', {
        params: { path: { assignmentId } },
      })
    ).data;
  const childStatus = async (assignmentId: string) => {
    const read = await client.GET(
      '/api/v1/learners/{learnerId}/classes/{classId}/assignments',
      { params: { path: { learnerId: ids.learnerId, classId } } },
    );
    assert.equal(read.response.status, 200);
    return read.data?.items.find((item) => item.assignmentId === assignmentId)
      ?.status;
  };

  teacher();
  const essay = await assign('essay');
  const late = await assign('late');

  learner();
  const first = await submit(essay.assignmentId, 'First draft');
  assert.equal(first.response.status, 201, JSON.stringify(first.error));
  const firstId = first.data!.submissionId;
  await passDue(essay, late);
  learner();
  // The accepted submission is answered again; new work is past due.
  assert.equal(
    (await submit(essay.assignmentId, 'First draft')).data?.submissionId,
    firstId,
  );
  assert.equal(
    (await submit(essay.assignmentId, 'Second draft')).response.status,
    404,
  );
  const until = inHours(24);
  // A learner cannot reopen work.
  assert.ok(
    [403, 404].includes(
      (await reopen(essay.evaluationId, firstId, 'learner-reopen', until))
        .response.status,
    ),
  );

  teacher();
  assert.equal(
    (await reopen(essay.evaluationId, undefined, 'stale-reopen', until))
      .response.status,
    409,
  );
  assert.equal(
    (await reopen(essay.evaluationId, firstId, 'past-reopen', inHours(-1)))
      .response.status,
    422,
  );
  const returned = await reopen(
    essay.evaluationId,
    firstId,
    'return-essay',
    until,
  );
  assert.equal(returned.response.status, 200, JSON.stringify(returned.error));
  assert.deepEqual(
    (await reopen(essay.evaluationId, firstId, 'return-essay', until)).data,
    returned.data,
  );
  assert.equal(
    (await reopen(essay.evaluationId, firstId, 'return-essay', until, 'Other.'))
      .response.status,
    409,
  );

  guardian();
  assert.equal(await childStatus(essay.assignmentId), 'returned');
  assert.equal(await childStatus(late.assignmentId), 'past_due');
  // A guardian sees what was assigned, never what the learner wrote.
  assert.deepEqual((await myWork(essay.assignmentId))?.items, []);

  learner();
  const before = await myWork(essay.assignmentId);
  assert.equal(before?.items[0]?.text, 'First draft');
  assert.equal(before?.items[0]?.state, 'returned');
  assert.equal(before?.items[0]?.returnNote, 'Add a source.');
  assert.equal(before?.reopening?.open, true);
  assert.equal(
    database.read(
      `SELECT count(*) FROM notifications WHERE person_id='${ids.learnerId}'
         AND payload->>'source'='work_reopened' AND payload->>'assignmentId'='${essay.assignmentId}'`,
    ),
    '1',
  );
  const notices = await client.GET('/api/v1/me/notifications', {
    params: { query: { limit: 50 } },
  });
  assert.equal(
    notices.data?.items.find(
      (item) =>
        item.payload['source'] === 'work_reopened' &&
        item.payload['assignmentId'] === essay.assignmentId,
    )?.context?.title,
    'essay',
  );
  const second = await submit(essay.assignmentId, 'Second draft');
  assert.equal(second.response.status, 201, JSON.stringify(second.error));
  // One reopening accepts one submission, and its replay.
  assert.equal(
    (await submit(essay.assignmentId, 'Second draft')).data?.submissionId,
    second.data?.submissionId,
  );
  assert.equal(
    (await submit(essay.assignmentId, 'Third draft')).response.status,
    404,
  );
  const after = await myWork(essay.assignmentId);
  assert.deepEqual(
    after?.items.map((item) => [item.attempt, item.text, item.state]),
    [
      [2, 'Second draft', 'submitted'],
      [1, 'First draft', 'returned'],
    ],
  );
  assert.equal(after?.reopening?.open, false);

  // Work that was never sent is accepted late, with a file.
  const attach = async (idempotencyKey: string) => {
    const mine = await client.GET(
      '/api/v1/assignments/{assignmentId}/my-work',
      { params: { path: { assignmentId: late.assignmentId } } },
    );
    assert.ok(mine.data?.operationId);
    return client.POST('/api/v1/files/uploads', {
      body: {
        operationId: mine.data.operationId,
        contentType: 'application/pdf',
        size: 16,
        sha256: 'a'.repeat(64),
        recipientId: database.read(
          `SELECT ar.id FROM assignment_recipients ar JOIN assignment_revisions v ON v.id=ar.assignment_revision_id
            WHERE v.assignment_id='${late.assignmentId}' AND ar.class_enrollment_id='${ids.enrollmentId}'`,
        ),
        idempotencyKey,
      },
    });
  };
  assert.equal((await attach('file-past-due')).response.status, 404);
  teacher();
  assert.equal(
    (await reopen(late.evaluationId, undefined, 'accept-late', until)).response
      .status,
    200,
  );
  learner();
  const attached = await attach('file-reopened');
  assert.equal(attached.response.status, 200, JSON.stringify(attached.error));
  assert.equal((await submit(late.assignmentId, 'Late')).response.status, 201);
  guardian();
  assert.equal(await childStatus(late.assignmentId), 'submitted');
  // Authority that does not cover the gradebook reads none of it.
  await guardianCovers({ enrollment: true });
  guardian();
  const unscoped = await client.GET(
    '/api/v1/learners/{learnerId}/classes/{classId}/assignments',
    { params: { path: { learnerId: ids.learnerId, classId } } },
  );
  assert.deepEqual(unscoped.data?.items ?? [], []);

  // --- Automatic missing work -------------------------------------------
  const rulePath = { params: { path: { classId } } };
  const setRule = (active: boolean, afterHours: number) =>
    client.PUT('/api/v1/classes/{classId}/missing-work-rule', {
      ...rulePath,
      body: { active, afterHours },
    });
  /** What the scheduled pass records as missing in this Class. */
  const missing = async () => {
    await runScheduledReminders(database);
    return database.read(
      `SELECT string_agg(v.evaluation_id || ':' || (v.released_at IS NOT NULL) || ':' || (v.evaluator_id='${ids.teacherId}'), ',')
         FROM evaluation_revisions v
        WHERE v.class_id='${classId}' AND v.disposition='missing'`,
    );
  };
  learner();
  assert.ok([403, 404].includes((await setRule(true, 0)).response.status));
  assert.ok(
    [403, 404].includes(
      (
        await client.GET(
          '/api/v1/classes/{classId}/missing-work-rule',
          rulePath,
        )
      ).response.status,
    ),
  );
  teacher();
  const older = await assign('older');
  const reopened = await assign('reopened');
  const answered = await assign('answered');
  const absent = await assign('absent');
  await passDue(older);
  const turnedOn = await setRule(true, 1);
  assert.equal(turnedOn.response.status, 200, JSON.stringify(turnedOn.error));
  assert.equal(turnedOn.data?.active, true);
  learner();
  assert.equal(
    (await submit(answered.assignmentId, 'Answered')).response.status,
    201,
  );
  await passDue(reopened, answered, absent);
  assert.equal(
    (await reopen(reopened.evaluationId, undefined, 'extend-work', until))
      .response.status,
    200,
  );
  // The rule waits its hour. Without the wait, only work that fell due after
  // the rule was turned on counts, and changing the wait keeps that moment.
  assert.equal(await missing(), '');
  assert.equal((await setRule(true, 0)).data?.active, true);
  // Nothing is recorded in the name of someone who left the Class.
  await offboardTeacher();
  assert.equal(await missing(), '');
  const roleAssignmentId = await reappointTeacher();
  const recorded = `${absent.evaluationId}:true:true`;
  assert.equal(await missing(), recorded);
  assert.equal(await missing(), recorded);
  teacher();
  assert.equal((await setRule(false, 1)).data?.active, false);

  // --- Scoring from the key ---------------------------------------------
  const options = [
    { id: 'o1', label: 'Two' },
    { id: 'o2', label: 'Four' },
    { id: 'o3', label: 'Five' },
  ];
  const questions = [
    ['single_choice', 'two', options, 'o1', '5'],
    ['single_choice', 'Four', options, 'o3', '0'],
    ['multiple_choice', 'Two; Five', options, ['o3', 'o1'], '5'],
    ['multiple_choice', 'Two; Five', options, ['o1'], '0'],
    ['numeric', '5', undefined, '5.0', '5'],
    ['numeric', 'about five', undefined, '5', null],
    ['single_choice', '', options, 'o1', null],
    ['text', 'Two', undefined, 'Two', null],
  ] as const;
  school();
  const itemVersionIds: string[] = [];
  for (const [index, [kind, answer, choices]] of questions.entries()) {
    const item = await client.POST(
      '/api/v1/assessment-item-banks/{bankId}/items',
      {
        params: { path: { bankId: ids.bankId } },
        body: {
          kind,
          prompt: {
            text: `Question ${index + 1}`,
            ...(choices ? { options: choices } : {}),
          },
          maxPoints: '5',
          scoringKey: { answer },
          idempotencyKey: `keyed-item-${index}`,
        },
      },
    );
    assert.equal(item.response.status, 201, JSON.stringify(item.error));
    const versionId = item.data!.versionId;
    itemVersionIds.push(versionId);
    await client.POST('/api/v1/assessment-item-versions/{versionId}/publish', {
      params: { path: { versionId } },
    });
  }
  const form = await client.POST('/api/v1/assessments', {
    body: {
      ownerId: ids.ownerId,
      title: 'Keyed quiz',
      configuration: { title: 'Keyed quiz', max_attempts: 1 },
      itemVersionIds,
      idempotencyKey: 'keyed-form',
    },
  });
  const versionId = form.data!.versionId;
  await client.POST('/api/v1/assessment-versions/{versionId}/publish', {
    params: { path: { versionId } },
  });
  teacher();
  const administration = await client.POST(
    '/api/v1/classes/{classId}/assessment-administrations',
    {
      params: { path: { classId } },
      body: {
        assessmentVersionId: versionId,
        opensAt: inHours(-1),
        closesAt: inHours(1),
        purpose: 'formative',
        requiresAccessGrant: false,
        requiresResultReview: false,
        idempotencyKey: 'keyed-administration',
      },
    },
  );
  const administrationId = administration.data!.administrationId;
  await client.POST(
    '/api/v1/assessment-administrations/{administrationId}/open',
    { params: { path: { administrationId } } },
  );
  const appointed = await client.POST(
    '/api/v1/assessment-administrations/{administrationId}/scorers',
    {
      params: { path: { administrationId } },
      body: {
        scorerId: ids.teacherId,
        roleAssignmentId,
        validFrom: inHours(-1),
        validTo: inHours(1),
        idempotencyKey: 'keyed-scorer',
      },
    },
  );
  const scoringAssignmentId = appointed.data!.scoringAssignmentId;
  const scoreKeys = (id = scoringAssignmentId) =>
    client.POST(
      '/api/v1/assessment-scoring-assignments/{scoringAssignmentId}/key-scores',
      { params: { path: { scoringAssignmentId: id } } },
    );

  learner();
  const attempt = await client.POST(
    '/api/v1/assessment-administrations/{administrationId}/attempts',
    {
      params: { path: { administrationId } },
      body: { enrollmentId: ids.enrollmentId, idempotencyKey: 'keyed-attempt' },
    },
  );
  assert.equal(attempt.response.status, 201, JSON.stringify(attempt.error));
  const attemptId = attempt.data!.attemptId;
  // Leaving the page keeps the attempt: it is offered again, not a second one.
  const openAssessment = async () =>
    (
      await client.GET('/api/v1/classes/{classId}/my-assessments', {
        params: { path: { classId } },
      })
    ).data?.items.find((item) => item.administrationId === administrationId);
  assert.equal((await openAssessment())?.attemptId, attemptId);
  const items =
    (
      await client.GET('/api/v1/assessment-attempts/{attemptId}/items', {
        params: { path: { attemptId } },
      })
    ).data?.items ?? [];
  assert.equal(items.length, questions.length);
  for (const item of items) {
    const saved = await client.POST(
      '/api/v1/assessment-attempts/{attemptId}/items/{itemId}/responses',
      {
        params: { path: { attemptId, itemId: item.itemId } },
        body: {
          expectedRevision: 0,
          response: { value: questions[item.position - 1]![3] },
          idempotencyKey: `keyed-response-${item.position}`,
        },
      },
    );
    assert.equal(saved.response.status, 201, JSON.stringify(saved.error));
  }
  await client.POST('/api/v1/assessment-attempts/{attemptId}/submit', {
    params: { path: { attemptId } },
  });
  assert.equal(await openAssessment(), undefined);
  assert.ok([403, 404].includes((await scoreKeys()).response.status));

  teacher();
  assert.ok(
    [403, 404].includes((await scoreKeys(randomUUID())).response.status),
  );
  const scored = await scoreKeys();
  assert.equal(scored.response.status, 200, JSON.stringify(scored.error));
  assert.deepEqual(scored.data, { scored: 5, remaining: 3 });
  // Again: nothing new to score, and nothing scored twice.
  assert.deepEqual((await scoreKeys()).data, { scored: 0, remaining: 3 });
  const queue = await client.GET(
    '/api/v1/assessment-scoring-assignments/{scoringAssignmentId}/responses',
    { params: { path: { scoringAssignmentId }, query: { limit: 99 } } },
  );
  assert.deepEqual(
    [...(queue.data?.items ?? [])]
      .sort((a, b) => a.itemPosition - b.itemPosition)
      .map((item) => [
        item.scoreRevision,
        item.points === null ? null : String(Number(item.points)),
      ]),
    questions.map(([, , , , points]) => [points === null ? 0 : 1, points]),
  );
}
