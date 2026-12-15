import assert from 'node:assert/strict';
import test from 'node:test';
import type { QueryResult, QueryResultRow } from 'pg';
import type { Sql } from '../src/foundation/database.js';
import {
  findRecipient,
  findTeacherSubmission,
  findTeacherSubmissionInClass,
} from '../src/modules/learning/service.js';

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function fixture(rows: QueryResultRow[]) {
  const calls: { statement: string; values: readonly unknown[] }[] = [];
  const sql: Sql = {
    query<T extends QueryResultRow>(
      statement: string,
      values: readonly unknown[] = [],
    ): Promise<QueryResult<T>> {
      calls.push({ statement, values });
      return Promise.resolve({ rows } as unknown as QueryResult<T>);
    },
  };
  return { sql, calls };
}

void test('recipient lookup uses one exact authorized projection', async () => {
  const assignmentId = id(1);
  const { sql, calls } = fixture([{ id: id(2), assignment_id: assignmentId }]);
  assert.equal((await findRecipient(sql, assignmentId))?.id, id(2));
  assert.equal(calls.length, 1);
  assert.match(calls[0]!.statement, /my_assignment_recipient_by_id/);
  assert.deepEqual(calls[0]!.values, [assignmentId]);
});

void test('teacher lookup uses one exact authorized projection', async () => {
  const submissionId = id(3);
  const classId = id(4);
  const { sql, calls } = fixture([
    { submission_id: submissionId, class_id: classId },
  ]);
  const found = await findTeacherSubmission(sql, submissionId);
  assert.equal(found?.classId, classId);
  assert.equal(found?.row.submission_id, submissionId);
  assert.equal(calls.length, 1);
  assert.match(calls[0]!.statement, /teacher_submission_by_id/);
  assert.deepEqual(calls[0]!.values, [submissionId, null]);
});

void test('known class readback binds both class and submission', async () => {
  const classId = id(1);
  const submissionId = id(2);
  const { sql, calls } = fixture([
    { submission_id: submissionId, class_id: classId },
  ]);
  assert.equal(
    (await findTeacherSubmissionInClass(sql, classId, submissionId))
      ?.submission_id,
    submissionId,
  );
  assert.equal(calls.length, 1);
  assert.match(calls[0]!.statement, /class_id = \$2/);
  assert.deepEqual(calls[0]!.values, [submissionId, classId]);
});

void test('unknown or denied records remain indistinguishable', async () => {
  const { sql, calls } = fixture([]);
  assert.equal(await findRecipient(sql, id(1)), undefined);
  assert.equal(await findTeacherSubmission(sql, id(1)), undefined);
  assert.equal(
    await findTeacherSubmissionInClass(sql, id(2), id(1)),
    undefined,
  );
  assert.equal(calls.length, 3);
});
