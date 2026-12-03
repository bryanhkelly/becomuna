import assert from 'node:assert/strict';
import test from 'node:test';
import type { QueryResult, QueryResultRow } from 'pg';
import type { Sql } from '../src/foundation/database.js';
import {
  findRecipient,
  findTeacherSubmission,
} from '../src/modules/learning/service.js';

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

// Backing becomuna_auth projections cap each result at 100 and use UUID
// keyset cursors. This stub models those same query boundaries.
function pagedSql(
  classes: Array<{ id: string; cursor_id: string }>,
  records: Array<{ id: string; assignment_id?: string; submission_id?: string }>,
): Sql {
  return {
    async query<T extends QueryResultRow>(
      statement: string,
      values: readonly unknown[] = [],
    ): Promise<QueryResult<T>> {
      const after = (statement.includes('my_classes(') ||
      statement.includes('my_teaching_classes(')
        ? values[0]
        : values[2]) as string | null;
      const source =
        statement.includes('my_classes(') ||
        statement.includes('my_teaching_classes(')
          ? classes
          : records;
      const key = source === classes ? 'cursor_id' : 'id';
      const rows = source
        .filter((item) => !after || item[key] > after)
        .slice(0, 100);
      return { rows } as unknown as QueryResult<T>;
    },
  };
}

void test('assignment lookup traverses every class and assignment page', async () => {
  const classes = Array.from({ length: 101 }, (_, index) => ({
    id: id(index + 1),
    cursor_id: id(index + 1001),
  }));
  const assignments = Array.from({ length: 101 }, (_, index) => ({
    id: id(index + 2001),
    assignment_id: id(index + 3001),
  }));
  const target = assignments[100]!;
  const sql = pagedSql(classes, assignments);
  const found = await findRecipient(sql, target.assignment_id);
  assert.equal(found?.id, target.id);
  assert.equal(
    await findRecipient(sql, id(9999)),
    undefined,
  );
});

void test('teacher submission lookup traverses every submission page', async () => {
  const classes = [{ id: id(1), cursor_id: id(1) }];
  const submissions = Array.from({ length: 101 }, (_, index) => ({
    id: id(index + 2001),
    submission_id: id(index + 2001),
  }));
  const target = submissions[100]!;
  const found = await findTeacherSubmission(
    pagedSql(classes, submissions),
    target.submission_id,
  );
  assert.equal(found?.classId, classes[0]?.id);
  assert.equal(found?.row.submission_id, target.submission_id);
});
