import type { Sql } from '../../foundation/database.js';
import { hasDatabaseFunction } from '../../foundation/installed-function.js';

/** Whether the database has staff files and facilitator guides (migration 0294). */
export async function hasLessonStaffContent(sql: Sql) {
  return hasDatabaseFunction(
    sql,
    'becomuna_auth.write_lesson_facilitator_guide(uuid,text,uuid,text)',
  );
}

/** Whether the database has lesson links and session plans (migration 0283). */
export async function hasLessonDetails(sql: Sql) {
  return hasDatabaseFunction(
    sql,
    'becomuna_auth.write_lesson_details(uuid,text,uuid,text,uuid[],text[],text[],text)',
  );
}

/** Whether the database has course details and languages (migration 0295). */
export async function hasCourseDetails(sql: Sql) {
  return hasDatabaseFunction(sql, 'becomuna_auth.course_version_about(uuid)');
}

/** The guide for whoever runs the room; empty text removes it (migration 0294). */
export function writeLessonFacilitatorGuide(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    lessonId: string;
    guide: string | null;
  },
) {
  return sql.query(
    'SELECT becomuna_auth.write_lesson_facilitator_guide($1,$2,$3,$4)',
    [input.sessionId, input.digest, input.lessonId, input.guide],
  );
}
