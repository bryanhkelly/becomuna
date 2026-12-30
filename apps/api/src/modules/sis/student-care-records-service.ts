import {
  withAttributedPrincipal as withActor,
  type Principal,
} from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import { requireMutationRowReceipt } from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import type {
  contactMethods,
  contactOutcomes,
} from './school-office-service.js';

export const incidentCategories = [
  'disruption',
  'disrespect',
  'bullying',
  'fighting',
  'property',
  'substance',
  'weapon',
  'technology',
  'attendance',
  'other',
] as const;
export const incidentActions = [
  'conversation',
  'warning',
  'restorative',
  'loss_of_privilege',
  'detention',
  'in_school_suspension',
  'out_of_school_suspension',
  'expulsion',
  'referral',
  'none',
  'other',
] as const;
export const incidentStates = ['open', 'resolved', 'closed'] as const;
export const alertKinds = ['allergy', 'condition', 'other'] as const;
export const exemptions = ['medical', 'religious', 'personal'] as const;
export const immunizationStates = ['met', 'exempt', 'due', 'missing'] as const;
export const medicationStates = [
  'current',
  'upcoming',
  'expired',
  'stopped',
] as const;
export const doseOutcomes = ['given', 'refused', 'missed'] as const;
export const healthViews = [
  'all',
  'missing',
  'due',
  'alerts',
  'medication',
] as const;

type One<T extends readonly unknown[]> = T[number];
type Page = {
  operationId: string;
  search?: string;
  limit: number;
  offset: number;
};
type Command = { idempotencyKey: string };

export interface StudentName {
  learnerId: string;
  givenName: string;
  familyName: string;
  gradeLevel: string | null;
}
export interface CareGuardian {
  personId: string;
  name: string;
  phone: string | null;
}
export interface IncidentSummary {
  incidentId: string;
  learnerId: string;
  givenName: string;
  familyName: string;
  occurredAt: string;
  category: One<typeof incidentCategories>;
  state: One<typeof incidentStates>;
  lastAction: One<typeof incidentActions> | null;
  familyReached: boolean;
  reportedByName: string;
}
export interface Incident {
  incidentId: string;
  learnerId: string;
  occurredAt: string;
  category: One<typeof incidentCategories>;
  state: One<typeof incidentStates>;
  description: string;
  place: string | null;
  earlier: number;
  guardians: CareGuardian[];
  entries: {
    entryId: string;
    recordedAt: string;
    kind: 'action' | 'contact';
    action: One<typeof incidentActions> | null;
    startsOn: string | null;
    endsOn: string | null;
    contactName: string | null;
    method: One<typeof contactMethods> | null;
    outcome: One<typeof contactOutcomes> | null;
    note: string | null;
    recordedByName: string;
  }[];
}
export interface HealthRecord {
  timezone: string;
  alerts: {
    alertId: string;
    kind: One<typeof alertKinds>;
    name: string;
    instructions: string | null;
    severe: boolean;
    shownAtDesk: boolean;
  }[];
  immunizations: {
    requirementId: string;
    title: string;
    dosesNeeded: number;
    doseDates: string[];
    exemption: One<typeof exemptions> | null;
    exemptUntil: string | null;
    dueOn: string | null;
    status: One<typeof immunizationStates>;
  }[];
  medications: {
    medicationId: string;
    medicine: string;
    dose: string;
    instructions: string;
    prescriber: string | null;
    signedByName: string;
    startsOn: string;
    endsOn: string;
    minHoursBetween: number | null;
    state: One<typeof medicationStates>;
    doses: {
      doseId: string;
      at: string;
      outcome: One<typeof doseOutcomes>;
      note: string | null;
      recordedByName: string;
    }[];
  }[];
}
export interface ImmunizationRequirement {
  requirementId: string;
  title: string;
  doses: number;
  fromGrade: number | null;
  toGrade: number | null;
}

/** Behavior incidents, health alerts, immunizations and medication. */
export function createStudentCareRecordsService(database: Database) {
  /** Reads one JSON value a governed function returns. */
  const read = <T>(credential: string, call: string, values: unknown[]) =>
    withActor(database, credential, true, async (sql) => {
      const result = await sql.query<{ value: T }>(
        `SELECT becomuna_auth.${call} AS value`,
        values,
      );
      return result.rows[0]!.value;
    });
  /** Runs one command and proves it answered for the record it was given. */
  const run = async (
    sql: Sql,
    principal: Principal,
    call: string,
    id: string,
    values: unknown[],
  ) => {
    const result = await sql.query<{ id: string }>(
      `SELECT becomuna_auth.${call} AS id`,
      [principal.sessionId, principal.digest, ...values],
    );
    requireMutationRowReceipt(result.rows, id, (row) => row.id);
    return id;
  };
  const create = (
    credential: string,
    kind: string,
    about: string,
    key: string,
    call: string,
    values: (id: string) => unknown[],
  ) =>
    withActor(database, credential, false, (sql, principal) => {
      const id = deterministicId([kind, principal.actorPersonId, about, key]);
      return run(sql, principal, call, id, values(id));
    });
  const change = (
    credential: string,
    call: string,
    id: string,
    values: unknown[],
  ) =>
    withActor(database, credential, false, (sql, principal) =>
      run(sql, principal, call, id, values),
    );
  return {
    behaviorStudents: async (
      credential: string,
      query: { operationId: string; search?: string },
    ) => ({
      items: await read<StudentName[]>(credential, 'behavior_students($1,$2)', [
        query.operationId,
        query.search ?? null,
      ]),
    }),
    incidents: (credential: string, query: Page & { view: 'open' | 'all' }) =>
      read<{ total: number; items: IncidentSummary[] }>(
        credential,
        'behavior_incidents($1,$2,$3,$4,$5)',
        [
          query.operationId,
          query.view,
          query.search ?? null,
          query.limit,
          query.offset,
        ],
      ),
    incident: (credential: string, incidentId: string) =>
      read<Incident>(credential, 'behavior_incident($1)', [incidentId]),
    async recordIncident(
      credential: string,
      body: Command & {
        operationId: string;
        learnerId: string;
        occurredAt: string;
        category: string;
        place?: string;
        description: string;
      },
    ) {
      return {
        incidentId: await create(
          credential,
          'behavior-incident',
          body.learnerId,
          body.idempotencyKey,
          'record_behavior_incident($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          (id) => [
            id,
            body.operationId,
            body.learnerId,
            body.occurredAt,
            body.category,
            body.place ?? null,
            body.description,
          ],
        ),
      };
    },
    async addEntry(
      credential: string,
      incidentId: string,
      body: Command & {
        kind: 'action' | 'contact';
        action?: string;
        startsOn?: string;
        endsOn?: string;
        contactName?: string;
        method?: string;
        outcome?: string;
        note?: string;
      },
    ) {
      return {
        entryId: await create(
          credential,
          'incident-entry',
          incidentId,
          body.idempotencyKey,
          'add_incident_entry($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
          (id) => [
            id,
            incidentId,
            body.kind,
            body.action ?? null,
            body.startsOn ?? null,
            body.endsOn ?? null,
            body.contactName ?? null,
            body.method ?? null,
            body.outcome ?? null,
            body.note ?? null,
          ],
        ),
      };
    },
    async finishIncident(
      credential: string,
      incidentId: string,
      state: 'resolved' | 'closed',
      reason: string | null,
    ) {
      await change(
        credential,
        'finish_behavior_incident($1,$2,$3,$4,$5)',
        incidentId,
        [incidentId, state, reason],
      );
      return { incidentId };
    },
    students: (
      credential: string,
      query: Page & { view: One<typeof healthViews> },
    ) =>
      read<{
        total: number;
        enrolled: number;
        missing: number;
        due: number;
        items: (StudentName & {
          missing: number;
          due: number;
          nextDueOn: string | null;
          needed: string[];
          alerts: number;
          medications: number;
        })[];
      }>(credential, 'student_health_list($1,$2,$3,$4,$5)', [
        query.operationId,
        query.view,
        query.search ?? null,
        query.limit,
        query.offset,
      ]),
    student: (credential: string, operationId: string, learnerId: string) =>
      read<HealthRecord & StudentName & { guardians: CareGuardian[] }>(
        credential,
        'student_health($1,$2)',
        [operationId, learnerId],
      ),
    mine(credential: string, learnerId: string) {
      return withActor(database, credential, true, async (sql, principal) => {
        const result = await sql.query<{
          items: (HealthRecord & {
            operationId: string;
            operationName: string;
          })[];
        }>('SELECT becomuna_auth.my_student_health($1,$2,$3) AS items', [
          principal.sessionId,
          principal.digest,
          learnerId,
        ]);
        return { items: result.rows[0]!.items };
      });
    },
    async addAlert(
      credential: string,
      body: Command & {
        operationId: string;
        learnerId: string;
        kind: string;
        name: string;
        instructions?: string;
        severe: boolean;
        shownAtDesk: boolean;
      },
    ) {
      return {
        alertId: await create(
          credential,
          'health-alert',
          body.learnerId,
          body.idempotencyKey,
          'add_health_alert($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
          (id) => [
            id,
            body.operationId,
            body.learnerId,
            body.kind,
            body.name,
            body.instructions ?? null,
            body.severe,
            body.shownAtDesk,
          ],
        ),
      };
    },
    async endAlert(credential: string, alertId: string) {
      await change(credential, 'end_health_alert($1,$2,$3)', alertId, [
        alertId,
      ]);
      return { alertId };
    },
    requirements: async (credential: string, operationId: string) => ({
      items: await read<ImmunizationRequirement[]>(
        credential,
        'immunization_requirements($1)',
        [operationId],
      ),
    }),
    /** Saving the same vaccine again changes it, so a retry does nothing. */
    saveRequirement(
      credential: string,
      body: {
        operationId: string;
        title: string;
        doses: number;
        fromGrade?: number;
        toGrade?: number;
      },
    ) {
      return withActor(database, credential, false, async (sql, principal) => {
        const result = await sql.query<{ id: string }>(
          'SELECT becomuna_auth.save_immunization_requirement($1,$2,$3,$4,$5,$6,$7) AS id',
          [
            principal.sessionId,
            principal.digest,
            body.operationId,
            body.title,
            body.doses,
            body.fromGrade ?? null,
            body.toGrade ?? null,
          ],
        );
        return { requirementId: result.rows[0]!.id };
      });
    },
    async retireRequirement(
      credential: string,
      operationId: string,
      requirementId: string,
    ) {
      await change(
        credential,
        'retire_immunization_requirement($1,$2,$3,$4)',
        requirementId,
        [operationId, requirementId],
      );
      return { requirementId };
    },
    async recordImmunization(
      credential: string,
      body: Command & {
        operationId: string;
        learnerId: string;
        requirementId: string;
        doseDates: string[];
        exemption?: string;
        exemptUntil?: string;
        dueOn?: string;
      },
    ) {
      return {
        recordId: await create(
          credential,
          'immunization',
          `${body.learnerId}:${body.requirementId}`,
          body.idempotencyKey,
          'record_immunization($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
          (id) => [
            id,
            body.operationId,
            body.learnerId,
            body.requirementId,
            body.doseDates,
            body.exemption ?? null,
            body.exemptUntil ?? null,
            body.dueOn ?? null,
          ],
        ),
      };
    },
    async permitMedication(
      credential: string,
      body: Command & {
        operationId: string;
        learnerId: string;
        medicine: string;
        dose: string;
        instructions: string;
        prescriber?: string;
        guardianId?: string;
        signedByName?: string;
        startsOn: string;
        endsOn: string;
        minHoursBetween?: number;
      },
    ) {
      return {
        medicationId: await create(
          credential,
          'medication',
          body.learnerId,
          body.idempotencyKey,
          'permit_medication($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',
          (id) => [
            id,
            body.operationId,
            body.learnerId,
            body.medicine,
            body.dose,
            body.instructions,
            body.prescriber ?? null,
            body.guardianId ?? null,
            body.signedByName ?? null,
            body.startsOn,
            body.endsOn,
            body.minHoursBetween ?? null,
          ],
        ),
      };
    },
    async endMedication(credential: string, medicationId: string) {
      await change(credential, 'end_medication($1,$2,$3)', medicationId, [
        medicationId,
      ]);
      return { medicationId };
    },
    async recordDose(
      credential: string,
      medicationId: string,
      body: Command & { at: string; outcome: string; note?: string },
    ) {
      return {
        doseId: await create(
          credential,
          'medication-dose',
          medicationId,
          body.idempotencyKey,
          'record_medication_dose($1,$2,$3,$4,$5,$6,$7)',
          (id) => [id, medicationId, body.at, body.outcome, body.note ?? null],
        ),
      };
    },
    async removeDose(credential: string, doseId: string, reason: string) {
      await change(credential, 'remove_medication_dose($1,$2,$3,$4)', doseId, [
        doseId,
        reason,
      ]);
      return { doseId };
    },
  };
}
