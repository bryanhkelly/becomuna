import type { Sql } from '../../foundation/database.js';

/** Whether the database has lesson links and session plans (migration 0283). */
export async function hasLessonDetails(sql: Sql) {
  const { rows } = await sql.query<{ available: boolean }>(
    "SELECT to_regprocedure('becomuna_auth.write_lesson_details(uuid,text,uuid,text,uuid[],text[],text[],text)') IS NOT NULL AS available",
  );
  return rows[0]?.available === true;
}
