import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { createBecomunaClient } from '../../../../../packages/sdk/src/index.js';

/**
 * Keyed scoring, returned and late work, automatic missing work and what a
 * guardian sees assigned, inside the WS-04 Class.
 */
export async function exerciseReturnsAndKeys({
  client,
  teacher,
  learner,
  guardian,
  sql,
  ids,
}: {
  client: ReturnType<typeof createBecomunaClient>;
  teacher: () => Promise<void>;
  learner: () => Promise<void>;
  guardian: () => Promise<void>;
  sql: (statement: string) => string;
  ids: {
    classId: string;
    enrollmentId: string;
    learnerId: string;
    teacherId: string;
    ownerId: string;
    bankId: string;
    roleAssignmentId: string;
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
    const evaluationId = sql(
      `SELECT e.id FROM evaluations e JOIN gradebook_items i ON i.id=e.item_id
        WHERE i.assignment_id='${assignmentId}' AND e.class_enrollment_id='${ids.enrollmentId}'`,
    );
    return { assignmentId, evaluationId };
  };
  // Time passes: the due time is moved back rather than waited for.
  const passDue = (assignmentId: string, hours = 2) =>
    sql(
      `ALTER TABLE assignment_revisions DISABLE TRIGGER USER;
       UPDATE assignment_revisions SET due_at=now()-interval '${hours} hours' WHERE assignment_id='${assignmentId}';
       ALTER TABLE assignment_revisions ENABLE TRIGGER USER;`,
    );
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

  await teacher();
  const essay = await assign('essay');
  const late = await assign('late');

  await learner();
  const first = await submit(essay.assignmentId, 'First draft');
  assert.equal(first.response.status, 201, JSON.stringify(first.error));
  const firstId = first.data!.submissionId;
  passDue(essay.assignmentId);
  passDue(late.assignmentId);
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

  await teacher();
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

  await guardian();
  assert.equal(await childStatus(essay.assignmentId), 'returned');
  assert.equal(await childStatus(late.assignmentId), 'past_due');
  // A guardian sees what was assigned, never what the learner wrote.
  assert.deepEqual((await myWork(essay.assignmentId))?.items, []);

  await learner();
  const before = await myWork(essay.assignmentId);
  assert.equal(before?.items[0]?.text, 'First draft');
  assert.equal(before?.items[0]?.state, 'returned');
  assert.equal(before?.items[0]?.returnNote, 'Add a source.');
  assert.equal(before?.reopening?.open, true);
  assert.equal(
    sql(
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
        recipientId: sql(
          `SELECT ar.id FROM assignment_recipients ar JOIN assignment_revisions v ON v.id=ar.assignment_revision_id
            WHERE v.assignment_id='${late.assignmentId}' AND ar.class_enrollment_id='${ids.enrollmentId}'`,
        ),
        idempotencyKey,
      },
    });
  };
  assert.equal((await attach('file-past-due')).response.status, 404);
  await teacher();
  assert.equal(
    (await reopen(late.evaluationId, undefined, 'accept-late', until)).response
      .status,
    200,
  );
  await learner();
  const attached = await attach('file-reopened');
  assert.equal(attached.response.status, 200, JSON.stringify(attached.error));
  assert.equal((await submit(late.assignmentId, 'Late')).response.status, 201);
  await guardian();
  assert.equal(await childStatus(late.assignmentId), 'submitted');
  // Authority that does not cover the gradebook reads none of it.
  const guardianScope = (scope: string) =>
    sql(
      `ALTER TABLE guardian_authorities DISABLE TRIGGER USER;
       UPDATE guardian_authorities SET scope='${scope}' WHERE dependent_id='${ids.learnerId}';
       ALTER TABLE guardian_authorities ENABLE TRIGGER USER;`,
    );
  guardianScope('{"enrollment":true}');
  const unscoped = await client.GET(
    '/api/v1/learners/{learnerId}/classes/{classId}/assignments',
    { params: { path: { learnerId: ids.learnerId, classId } } },
  );
  assert.deepEqual(unscoped.data?.items ?? [], []);
  guardianScope('{"gradebook":true}');

  // --- Automatic missing work -------------------------------------------
  const rulePath = { params: { path: { classId } } };
  const setRule = (active: boolean, afterHours: number) =>
    client.PUT('/api/v1/classes/{classId}/missing-work-rule', {
      ...rulePath,
      body: { active, afterHours },
    });
  const record = () =>
    Number(
      sql(
        `SET ROLE becomuna_communications_worker;
         SELECT becomuna_auth.record_due_missing_work(100);`,
      )
        .split('\n')
        .at(-1),
    );
  await learner();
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
  await teacher();
  const older = await assign('older');
  const reopened = await assign('reopened');
  const answered = await assign('answered');
  const absent = await assign('absent');
  passDue(older.assignmentId);
  const turnedOn = await setRule(true, 1);
  assert.equal(turnedOn.response.status, 200, JSON.stringify(turnedOn.error));
  assert.equal(turnedOn.data?.active, true);
  assert.equal(record(), 0);
  // Backdate the choice so the next work falls due after it.
  sql(
    `UPDATE class_missing_work_rules SET since=now()-interval '100 minutes' WHERE class_id='${classId}'`,
  );
  await learner();
  assert.equal(
    (await submit(answered.assignmentId, 'Answered')).response.status,
    201,
  );
  await teacher();
  for (const work of [reopened, answered, absent]) {
    passDue(work.assignmentId, 1);
    sql(
      `ALTER TABLE assignment_revisions DISABLE TRIGGER USER;
       UPDATE assignment_revisions SET due_at=now()-interval '61 minutes' WHERE assignment_id='${work.assignmentId}';
       ALTER TABLE assignment_revisions ENABLE TRIGGER USER;`,
    );
  }
  assert.equal(
    (await reopen(reopened.evaluationId, undefined, 'extend-work', until))
      .response.status,
    200,
  );
  // Nothing is recorded in the name of someone who left the Class.
  sql(
    `UPDATE class_staff_assignments SET valid_to=now()-interval '1 minute' WHERE class_id='${classId}' AND person_id='${ids.teacherId}'`,
  );
  assert.equal(record(), 0);
  sql(
    `UPDATE class_staff_assignments SET valid_to=NULL WHERE class_id='${classId}' AND person_id='${ids.teacherId}'`,
  );
  assert.equal(record(), 1);
  assert.equal(record(), 0);
  assert.equal(
    sql(
      `SELECT string_agg(e.id || ':' || v.disposition || ':' || (v.released_at IS NOT NULL) || ':' || (v.evaluator_id='${ids.teacherId}'), ',')
         FROM evaluation_revisions v JOIN evaluations e ON e.id=v.evaluation_id
        WHERE e.id IN ('${older.evaluationId}','${reopened.evaluationId}','${answered.evaluationId}','${absent.evaluationId}')`,
    ),
    `${absent.evaluationId}:missing:true:true`,
  );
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
        roleAssignmentId: ids.roleAssignmentId,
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

  await learner();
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

  await teacher();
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
