import {
  requireTeacherWorkspace,
  withAttributedPrincipal,
  withSessionPrincipal,
  type Principal,
} from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';

/** Runs a read or a command as a teacher of the class, in its workspace. */
export function createTeacherWork(database: Database) {
  function asTeacher<T>(
    credential: string,
    classId: string,
    work: (sql: Sql, principal: Principal) => Promise<T>,
  ) {
    return withSessionPrincipal(
      database,
      credential,
      true,
      async (sql, principal) => {
        await requireTeacherWorkspace(sql, principal, classId);
        return work(sql, principal);
      },
    );
  }

  function teacherCommand<T>(
    credential: string,
    classId: string,
    work: (sql: Sql, principal: Principal) => Promise<T>,
  ) {
    return withAttributedPrincipal(
      database,
      credential,
      false,
      async (sql, principal) => {
        await requireTeacherWorkspace(sql, principal, classId);
        return work(sql, principal);
      },
    );
  }

  return { asTeacher, teacherCommand };
}
