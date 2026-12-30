import {
  withAttributedPrincipal as withActor,
  type Principal,
} from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import { requireMutationRowReceipt } from '../../foundation/errors.js';
import { instant, pageInput, pageOf } from '../../foundation/http.js';
import { deterministicId } from '../../foundation/identity.js';
import type { HealthRecord } from './student-care-records-service.js';

export const officeEntryKinds = ['arrival', 'departure'] as const;
export const officeReasons = [
  'appointment',
  'illness',
  'family',
  'transport',
  'school_activity',
  'none_given',
  'other',
] as const;
export const officeStatuses = [
  'here',
  'left',
  'absent',
  'excused',
  'reported',
  'missing',
  'not_started',
  'not_expected',
] as const;
export const officeViews = [
  'all',
  'follow_up',
  'here',
  'left',
  'away',
] as const;
export const contactMethods = ['phone', 'email', 'in_person'] as const;
export const contactOutcomes = [
  'reached',
  'left_message',
  'no_answer',
  'wrong_details',
] as const;
export const attendanceStates = [
  'present',
  'absent',
  'late',
  'excused',
  'partial',
] as const;

/** The states a school's own code can stand for; present needs none. */
export const codeStates = ['absent', 'excused', 'late', 'partial'] as const;
type CodeState = (typeof codeStates)[number];
export type AttendanceCodeInput = {
  operationId: string;
  code: string;
  name: string;
  state: CodeState;
  excused: boolean;
  idempotencyKey: string;
};

type EntryKind = (typeof officeEntryKinds)[number];
type AttendanceState = (typeof attendanceStates)[number];

export type OfficeEntryInput = {
  enrollmentId: string;
  kind: EntryKind;
  occurredAt: string;
  reason: (typeof officeReasons)[number];
  excused: boolean;
  note?: string;
  authorizationId?: string;
  codeId?: string;
  idempotencyKey: string;
};
export type AbsenceContactInput = {
  enrollmentId: string;
  date: string;
  guardianId?: string;
  emergencyContactId?: string;
  method: (typeof contactMethods)[number];
  outcome: (typeof contactOutcomes)[number];
  note?: string;
  idempotencyKey: string;
};
/** One arrival or departure of several students together, such as siblings. */
export type OfficeGroupInput = Omit<
  OfficeEntryInput,
  'enrollmentId' | 'authorizationId'
> & { students: { enrollmentId: string; authorizationId?: string }[] };
export type EmergencyContactInput = {
  operationId: string;
  learnerId: string;
  givenName: string;
  familyName: string;
  relationship: string;
  phone: string;
  otherPhone?: string;
  mayCollect?: boolean;
  idempotencyKey: string;
};
export type HouseholdInput = {
  operationId: string;
  name: string;
  address?: string;
  phone?: string;
  memberIds: string[];
};
export type EmergencyContact = {
  contactId: string;
  givenName: string;
  familyName: string;
  relationship: string;
  phone: string;
  otherPhone: string | null;
  addedByFamily: boolean;
  /** A guardian named them, and pickup is open now. */
  mayCollect: boolean;
};
type Day = { operationId: string; date?: string };

/** What the database returns for one student; times are not yet API instants. */
type OfficeStudent = {
  healthAlerts: Omit<HealthRecord['alerts'][number], 'shownAtDesk'>[];
  leavesAlone: boolean;
  releaseStopped: boolean;
  /** Class time that day and how much was missed, once the desk has an entry. */
  classTime: { scheduledMinutes: number; missedMinutes: number } | null;
  collectors: {
    authorizationId: string;
    givenName: string;
    familyName: string;
    relationship: string | null;
  }[];
  guardians: {
    personId: string;
    givenName: string;
    familyName: string;
    phone: string | null;
    email: string | null;
  }[];
  emergencyContacts: EmergencyContact[];
  households: {
    householdId: string;
    name: string;
    address: string | null;
    phone: string | null;
    members: { personId: string; givenName: string; familyName: string }[];
  }[];
  siblings: {
    enrollmentId: string;
    givenName: string;
    familyName: string;
    gradeLevel: string | null;
    status: (typeof officeStatuses)[number];
    /** Collectors of this student who may also take the sibling. */
    release: { authorizationId: string; siblingAuthorizationId: string }[];
  }[];
  entries: {
    entryId: string;
    kind: EntryKind;
    occurredAt: string;
    reason: (typeof officeReasons)[number];
    excused: boolean;
    note: string | null;
    code: string | null;
    collectorName: string | null;
    recordedByName: string;
  }[];
  contacts: {
    contactId: string;
    recordedAt: string;
    guardianName: string | null;
    emergencyContactName: string | null;
    method: (typeof contactMethods)[number];
    outcome: (typeof contactOutcomes)[number];
    note: string | null;
    recordedByName: string;
  }[];
};
type EntryReceipt = {
  entry_id: string;
  attendance_state: AttendanceState | null;
};

const at = (value: string) => instant(new Date(value));

/** One desk entry; a group is several of these in one transaction. */
async function recordEntry(
  sql: Sql,
  principal: Principal,
  body: OfficeEntryInput,
) {
  const id = (kind: string) =>
    commandId(principal, kind, body.enrollmentId, body.idempotencyKey);
  const entryId = id('school-office-entry');
  const result = await sql.query<EntryReceipt>(
    `SELECT * FROM becomuna_auth.record_school_office_entry(
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      principal.sessionId,
      principal.digest,
      entryId,
      id('school-office-attendance'),
      body.enrollmentId,
      body.kind,
      body.occurredAt,
      body.reason,
      body.excused,
      body.note ?? null,
      body.authorizationId ?? null,
      body.codeId ?? null,
    ],
  );
  const row = requireMutationRowReceipt(
    result.rows,
    entryId,
    (receipt) => receipt.entry_id,
  );
  return { entryId, attendanceState: row.attendance_state };
}

function commandId(principal: Principal, kind: string, ...keys: string[]) {
  return deterministicId([kind, principal.actorPersonId, ...keys]);
}

/** The front desk: who is here, late arrivals and early departures, and
 * following up on absences. The database decides who may do each, and moves
 * the day's official attendance with every entry. */
export function createSchoolOfficeService(database: Database) {
  return {
    summary(credential: string, query: Day) {
      return withActor(database, credential, true, async (sql) => {
        const result = await sql.query<{
          day: string;
          timezone: string;
          enrolled: number;
          here: number;
          left_early: number;
          away: number;
          follow_up: number;
        }>(
          `SELECT day::text, timezone, enrolled::integer, here::integer,
                  left_early::integer, away::integer, follow_up::integer
             FROM becomuna_auth.school_office_summary($1,$2)`,
          [query.operationId, query.date ?? null],
        );
        const row = result.rows[0]!;
        return {
          date: row.day,
          timezone: row.timezone,
          enrolled: row.enrolled,
          here: row.here,
          leftEarly: row.left_early,
          away: row.away,
          followUp: row.follow_up,
        };
      });
    },
    students(
      credential: string,
      query: Day & {
        view?: (typeof officeViews)[number];
        search?: string;
        enrollmentId?: string;
        limit?: number;
        cursor?: string;
      },
    ) {
      return withActor(database, credential, true, async (sql) => {
        const { limit, fetchLimit, after } = pageInput(query);
        const result = await sql.query<{
          enrollment_id: string;
          learner_id: string;
          given_name: string;
          family_name: string;
          student_number: string | null;
          grade_level: string | null;
          program_name: string;
          attendance_state: AttendanceState | null;
          status: (typeof officeStatuses)[number];
          needs_follow_up: boolean;
          last_entry_kind: EntryKind | null;
          last_entry_at: Date | null;
          contact_attempts: number;
        }>(
          'SELECT * FROM becomuna_auth.school_office_students($1,$2,$3,$4,$5,$6,$7)',
          [
            query.operationId,
            query.date ?? null,
            query.view ?? 'all',
            query.search ?? null,
            fetchLimit,
            after,
            query.enrollmentId ?? null,
          ],
        );
        return pageOf(
          result.rows.map((row) => ({
            enrollmentId: row.enrollment_id,
            learnerId: row.learner_id,
            givenName: row.given_name,
            familyName: row.family_name,
            studentNumber: row.student_number,
            gradeLevel: row.grade_level,
            programName: row.program_name,
            attendanceState: row.attendance_state,
            status: row.status,
            needsFollowUp: row.needs_follow_up,
            lastEntryKind: row.last_entry_kind,
            lastEntryAt: row.last_entry_at ? instant(row.last_entry_at) : null,
            contactAttempts: row.contact_attempts,
          })),
          limit,
          (row) => row.enrollmentId,
        );
      });
    },
    student(credential: string, enrollmentId: string, query: Day) {
      return withActor(database, credential, true, async (sql) => {
        const result = await sql.query<{ student: OfficeStudent }>(
          'SELECT becomuna_auth.school_office_student($1,$2,$3) AS student',
          [query.operationId, enrollmentId, query.date ?? null],
        );
        const { student } = result.rows[0]!;
        return {
          ...student,
          entries: student.entries.map((entry) => ({
            ...entry,
            occurredAt: at(entry.occurredAt),
          })),
          contacts: student.contacts.map((contact) => ({
            ...contact,
            recordedAt: at(contact.recordedAt),
          })),
        };
      });
    },
    recordEntry(credential: string, body: OfficeEntryInput) {
      return withActor(database, credential, false, (sql, principal) =>
        recordEntry(sql, principal, body),
      );
    },
    /** All of them or none; each needs what they would need alone. */
    recordGroup(credential: string, { students, ...shared }: OfficeGroupInput) {
      return withActor(database, credential, false, async (sql, principal) => {
        const items = [];
        // One order for everyone, so two desks cannot wait on each other.
        for (const student of [...students].sort((a, b) =>
          a.enrollmentId.localeCompare(b.enrollmentId),
        ))
          items.push({
            enrollmentId: student.enrollmentId,
            ...(await recordEntry(sql, principal, { ...shared, ...student })),
          });
        return { items };
      });
    },
    voidEntry(credential: string, entryId: string, reason: string) {
      return withActor(database, credential, false, async (sql, principal) => {
        const result = await sql.query<EntryReceipt>(
          'SELECT * FROM becomuna_auth.void_school_office_entry($1,$2,$3,$4)',
          [principal.sessionId, principal.digest, entryId, reason],
        );
        const row = requireMutationRowReceipt(
          result.rows,
          entryId,
          (receipt) => receipt.entry_id,
        );
        return { entryId, attendanceState: row.attendance_state };
      });
    },
    recordContact(credential: string, body: AbsenceContactInput) {
      return withActor(database, credential, false, async (sql, principal) => {
        const contactId = commandId(
          principal,
          'absence-contact',
          body.enrollmentId,
          body.idempotencyKey,
        );
        const result = await sql.query<{ id: string }>(
          `SELECT becomuna_auth.record_absence_contact(
             $1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS id`,
          [
            principal.sessionId,
            principal.digest,
            contactId,
            body.enrollmentId,
            body.date,
            body.guardianId ?? null,
            body.method,
            body.outcome,
            body.note ?? null,
            body.emergencyContactId ?? null,
          ],
        );
        requireMutationRowReceipt(result.rows, contactId, (row) => row.id);
        return { contactId };
      });
    },
    codes(credential: string, operationId: string) {
      return withActor(database, credential, true, async (sql) => {
        const result = await sql.query<{
          id: string;
          code: string;
          name: string;
          state: CodeState;
          excused: boolean;
        }>('SELECT * FROM becomuna_auth.list_attendance_codes($1)', [
          operationId,
        ]);
        return {
          items: result.rows.map(({ id, ...code }) => ({
            codeId: id,
            ...code,
          })),
        };
      });
    },
    createCode(credential: string, body: AttendanceCodeInput) {
      return withActor(database, credential, false, async (sql, principal) => {
        const codeId = commandId(
          principal,
          'attendance-code',
          body.operationId,
          body.idempotencyKey,
        );
        const result = await sql.query<{ id: string }>(
          `SELECT becomuna_auth.create_attendance_code(
             $1,$2,$3,$4,$5,$6,$7,$8) AS id`,
          [
            principal.sessionId,
            principal.digest,
            codeId,
            body.operationId,
            body.code,
            body.name,
            body.state,
            body.excused,
          ],
        );
        requireMutationRowReceipt(result.rows, codeId, (row) => row.id);
        return { codeId };
      });
    },
    retireCode(credential: string, codeId: string) {
      return withActor(database, credential, false, async (sql, principal) => {
        const result = await sql.query<{ id: string }>(
          'SELECT becomuna_auth.retire_attendance_code($1,$2,$3) AS id',
          [principal.sessionId, principal.digest, codeId],
        );
        requireMutationRowReceipt(result.rows, codeId, (row) => row.id);
        return { codeId };
      });
    },
    concerns(
      credential: string,
      query: { operationId: string; limit?: number },
    ) {
      return withActor(database, credential, true, async (sql) => {
        const result = await sql.query<{
          enrollment_id: string;
          learner_id: string;
          given_name: string;
          family_name: string;
          grade_level: string | null;
          enrolled_days: number;
          unmarked_days: number;
          missed_days: number;
          excused_days: number;
          late_days: number;
          unexcused_late_days: number;
          level: 'severe' | 'chronic' | 'at_risk';
          from_date: string;
          to_date: string;
          total: number;
        }>(
          `SELECT enrollment_id, learner_id, given_name, family_name, grade_level,
                  enrolled_days::integer, unmarked_days::integer,
                  missed_days::integer,
                  excused_days::integer, late_days::integer,
                  unexcused_late_days::integer, level,
                  from_date::text, to_date::text, total::integer
             FROM becomuna_auth.school_attendance_concerns($1,$2)`,
          [query.operationId, query.limit ?? 50],
        );
        const first = result.rows[0];
        return {
          from: first?.from_date ?? null,
          to: first?.to_date ?? null,
          total: first?.total ?? 0,
          items: result.rows.map((row) => ({
            enrollmentId: row.enrollment_id,
            learnerId: row.learner_id,
            givenName: row.given_name,
            familyName: row.family_name,
            gradeLevel: row.grade_level,
            enrolledDays: row.enrolled_days,
            unmarkedDays: row.unmarked_days,
            missedDays: row.missed_days,
            excusedDays: row.excused_days,
            lateDays: row.late_days,
            unexcusedLateDays: row.unexcused_late_days,
            level: row.level,
          })),
        };
      });
    },
  };
}
