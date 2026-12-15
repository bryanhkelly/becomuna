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

// Model the 100-row limit and UUID keyset pagination of the authorized
// becomuna_auth projections without accessing or mutating a database.
function pagedSql(
  classes: Array<{ id: string; cursor_id: string }>,
  records: Array<{
    id: string;
    assignment_id?: string;
    submission_id?: string;
  }>,
  recordClassId: string,
  calls: string[] = [],
): Sql {
  return {
    query<T extends QueryResultRow>(
      statement: string,
      values: readonly unknown[] = [],
    ): Promise<QueryResult<T>> {
      calls.push(statement);
      const isClasses =
        statement.includes('my_classes(') ||
        statement.includes('my_teaching_classes(');
      const after = (isClasses ? values[0] : values[2]) as string | null;
      const selectedClassId = values[0];
      const source = isClasses
        ? classes
        : selectedClassId === recordClassId
          ? records
          : [];
      const rows = source
        .filter((item) => {
          const cursor = 'cursor_id' in item ? item.cursor_id : item.id;
          return !after || cursor > after;
        })
        .slice(0, 100);
      return Promise.resolve({ rows } as unknown as QueryResult<T>);
    },
  };
}

void test('assignment lookup traverses class and assignment pages', async () => {
  const classes = Array.from({ length: 101 }, (_, index) => ({
    id: id(index + 1),
    cursor_id: id(index + 1001),
  }));
  const assignments = Array.from({ length: 101 }, (_, index) => ({
    id: id(index + 2001),
    assignment_id: id(index + 3001),
  }));
  const target = assignments[100]!;
  const sql = pagedSql(classes, assignments, classes[100]!.id);
  const found = await findRecipient(sql, target.assignment_id);
  assert.equal(found?.id, target.id);
  assert.equal(await findRecipient(sql, id(9999)), undefined);
});

void test('teacher lookup traverses submission pages', async () => {
  const classes = [{ id: id(1), cursor_id: id(1) }];
  const submissions = Array.from({ length: 101 }, (_, index) => ({
    id: id(index + 2001),
    submission_id: id(index + 2001),
  }));
  const target = submissions[100]!;
  const found = await findTeacherSubmission(
    pagedSql(classes, submissions, classes[0]!.id),
    target.submission_id,
  );
  assert.equal(found?.classId, classes[0]?.id);
  assert.equal(found?.row.submission_id, target.submission_id);
});

void test('known class readback does not scan teaching classes', async () => {
  const classId = id(1);
  const target = id(2);
  const calls: string[] = [];
  const sql = pagedSql(
    [],
    [{ id: target, submission_id: target }],
    classId,
    calls,
  );
  assert.equal(
    (await findTeacherSubmissionInClass(sql, classId, target))?.submission_id,
    target,
  );
  assert.equal(calls.length, 1);
  assert.match(calls[0]!, /class_submissions/);
});
