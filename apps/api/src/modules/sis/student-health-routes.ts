import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  idempotencyKeySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import {
  officeCredential as credential,
  officeErrors as errors,
  officeShared as shared,
} from './school-office-schemas.js';
import {
  alertKinds,
  doseOutcomes,
  exemptions,
  healthViews,
  immunizationStates,
  medicationStates,
  createStudentCareRecordsService,
} from './student-care-records-service.js';

const text = { type: 'string' } as const;
const nullableText = { ...text, nullable: true } as const;
const bool = { type: 'boolean' } as const;
const count = { type: 'integer' } as const;
const timestamp = { type: 'string', format: 'date-time' } as const;
const day = { type: 'string', format: 'date' } as const;
const nullableDay = { ...day, nullable: true } as const;
const words = <N extends number>(maxLength: N) =>
  ({ type: 'string', minLength: 1, maxLength, pattern: '\\S' }) as const;
const page = {
  operationId: uuidSchema,
  search: { type: 'string', maxLength: 100 },
  limit: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
  offset: { type: 'integer', minimum: 0, maximum: 100000, default: 0 },
} as const;
const studentName = {
  learnerId: uuidSchema,
  givenName: text,
  familyName: text,
  gradeLevel: nullableText,
} as const;
const guardians = {
  type: 'array',
  items: recordSchemaOf({
    personId: uuidSchema,
    name: text,
    phone: nullableText,
  }),
} as const;
const about = { operationId: uuidSchema, learnerId: uuidSchema } as const;
/** -1 is pre-kindergarten and 0 is kindergarten. */
const grade = { type: 'integer', minimum: -1, maximum: 12 } as const;
const doses = { type: 'integer', minimum: 1, maximum: 10 } as const;
const outcome = { type: 'string', enum: doseOutcomes } as const;
const requirementReceipt = recordSchemaOf({ requirementId: uuidSchema });
const medicationReceipt = recordSchemaOf({ medicationId: uuidSchema });
const doseReceipt = recordSchemaOf({ doseId: uuidSchema });
const alertReceipt = recordSchemaOf({ alertId: uuidSchema });
const record = {
  timezone: text,
  alerts: {
    type: 'array',
    items: recordSchemaOf({
      alertId: uuidSchema,
      kind: { type: 'string', enum: alertKinds },
      name: text,
      instructions: nullableText,
      severe: bool,
      shownAtDesk: bool,
    }),
  },
  immunizations: {
    type: 'array',
    items: recordSchemaOf({
      requirementId: uuidSchema,
      title: text,
      dosesNeeded: count,
      doseDates: { type: 'array', items: day },
      exemption: {
        type: 'string',
        enum: [...exemptions, null],
        nullable: true,
      },
      exemptUntil: nullableDay,
      dueOn: nullableDay,
      status: { type: 'string', enum: immunizationStates },
    }),
  },
  medications: {
    type: 'array',
    items: recordSchemaOf({
      medicationId: uuidSchema,
      medicine: text,
      dose: text,
      instructions: text,
      prescriber: nullableText,
      signedByName: text,
      startsOn: day,
      endsOn: day,
      minHoursBetween: { type: 'integer', nullable: true },
      state: { type: 'string', enum: medicationStates },
      /** The 30 most recent, newest first. */ doses: {
        type: 'array',
        items: recordSchemaOf({
          doseId: uuidSchema,
          at: timestamp,
          outcome,
          note: nullableText,
          recordedByName: text,
        }),
      },
    }),
  },
} as const;

/** Allergies and conditions, immunizations and medication at school. */
export function registerStudentHealthRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createStudentCareRecordsService(database);
  app.get(
    '/api/v1/student-health/students',
    {
      schema: {
        ...shared,
        operationId: 'listStudentHealth',
        summary: 'Enrolled students and what health staff still need',
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId'],
          properties: {
            ...page,
            view: { type: 'string', enum: healthViews, default: 'missing' },
          },
        },
        response: {
          200: recordSchemaOf({
            total: count,
            enrolled: count,
            /** Students missing an immunization. */ missing: count,
            /** Students with time left and nothing missing. */ due: count,
            items: {
              type: 'array',
              items: recordSchemaOf({
                ...studentName,
                missing: count,
                due: count,
                nextDueOn: nullableDay,
                needed: { type: 'array', items: text },
                alerts: count,
                medications: count,
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.students(credential(request, reply), request.query),
  );
  app.get(
    '/api/v1/student-health/students/:learnerId',
    {
      schema: {
        ...shared,
        operationId: 'getStudentHealth',
        summary: 'One student’s alerts, immunizations and medication',
        params: recordSchemaOf({ learnerId: uuidSchema }),
        querystring: recordSchemaOf({ operationId: uuidSchema }),
        response: {
          200: recordSchemaOf({ ...studentName, ...record, guardians }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.student(
        credential(request, reply),
        request.query.operationId,
        request.params.learnerId,
      ),
  );
  app.get(
    '/api/v1/me/student-health',
    {
      schema: {
        ...shared,
        operationId: 'getMyStudentHealth',
        summary: 'What each school holds about your child’s health',
        querystring: recordSchemaOf({ learnerId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                operationId: uuidSchema,
                operationName: text,
                ...record,
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.mine(credential(request, reply), request.query.learnerId),
  );
  app.post(
    '/api/v1/student-health/alerts',
    {
      schema: {
        ...shared,
        operationId: 'addHealthAlert',
        summary: 'Add an allergy or condition staff must know about',
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'operationId',
            'learnerId',
            'kind',
            'name',
            'severe',
            'shownAtDesk',
            'idempotencyKey',
          ],
          properties: {
            ...about,
            kind: { type: 'string', enum: alertKinds },
            name: words(120),
            instructions: words(500),
            severe: bool,
            shownAtDesk: bool,
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: { 200: alertReceipt, ...errors },
      },
    },
    async (request, reply) =>
      service.addAlert(credential(request, reply), request.body),
  );
  app.post(
    '/api/v1/student-health/alerts/:alertId/end',
    {
      schema: {
        ...shared,
        operationId: 'endHealthAlert',
        summary: 'End a health alert',
        params: recordSchemaOf({ alertId: uuidSchema }),
        response: { 200: alertReceipt, ...errors },
      },
    },
    async (request, reply) =>
      service.endAlert(credential(request, reply), request.params.alertId),
  );
  app.get(
    '/api/v1/student-health/immunization-requirements',
    {
      schema: {
        ...shared,
        operationId: 'listImmunizationRequirements',
        summary: 'Immunizations this school requires',
        querystring: recordSchemaOf({ operationId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                requirementId: uuidSchema,
                title: text,
                doses: count,
                fromGrade: { type: 'integer', nullable: true },
                toGrade: { type: 'integer', nullable: true },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.requirements(
        credential(request, reply),
        request.query.operationId,
      ),
  );
  app.post(
    '/api/v1/student-health/immunization-requirements',
    {
      schema: {
        ...shared,
        operationId: 'saveImmunizationRequirement',
        summary: 'Add an immunization, or change one with the same name',
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId', 'title', 'doses'],
          properties: {
            operationId: uuidSchema,
            title: words(120),
            doses,
            fromGrade: grade,
            toGrade: grade,
          },
        },
        response: { 200: requirementReceipt, ...errors },
      },
    },
    async (request, reply) =>
      service.saveRequirement(credential(request, reply), request.body),
  );
  app.post(
    '/api/v1/student-health/immunization-requirements/:requirementId/retire',
    {
      schema: {
        ...shared,
        operationId: 'retireImmunizationRequirement',
        summary: 'Stop requiring an immunization',
        params: recordSchemaOf({ requirementId: uuidSchema }),
        body: recordSchemaOf({ operationId: uuidSchema }),
        response: { 200: requirementReceipt, ...errors },
      },
    },
    async (request, reply) =>
      service.retireRequirement(
        credential(request, reply),
        request.body.operationId,
        request.params.requirementId,
      ),
  );
  app.post(
    '/api/v1/student-health/immunizations',
    {
      schema: {
        ...shared,
        operationId: 'recordImmunization',
        summary:
          'Record a student’s doses, exemption or due date for one immunization',
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'operationId',
            'learnerId',
            'requirementId',
            'doseDates',
            'idempotencyKey',
          ],
          properties: {
            ...about,
            requirementId: uuidSchema,
            /** Every dose, replacing what was recorded. */ doseDates: {
              type: 'array',
              maxItems: 10,
              items: day,
            },
            exemption: { type: 'string', enum: exemptions },
            exemptUntil: day,
            dueOn: day,
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: { 200: recordSchemaOf({ recordId: uuidSchema }), ...errors },
      },
    },
    async (request, reply) =>
      service.recordImmunization(credential(request, reply), request.body),
  );
  app.post(
    '/api/v1/student-health/medications',
    {
      schema: {
        ...shared,
        operationId: 'permitMedication',
        summary: 'Record a signed permission to give a medicine at school',
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'operationId',
            'learnerId',
            'medicine',
            'dose',
            'instructions',
            'startsOn',
            'endsOn',
            'idempotencyKey',
          ],
          properties: {
            ...about,
            medicine: words(120),
            dose: words(120),
            instructions: words(1000),
            prescriber: words(200),
            /** The guardian who signed, or their name when they have no account. */ guardianId:
              uuidSchema,
            signedByName: words(200),
            startsOn: day,
            endsOn: day,
            minHoursBetween: { type: 'integer', minimum: 1, maximum: 168 },
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: { 200: medicationReceipt, ...errors },
      },
    },
    async (request, reply) =>
      service.permitMedication(credential(request, reply), request.body),
  );
  app.post(
    '/api/v1/student-health/medications/:medicationId/end',
    {
      schema: {
        ...shared,
        operationId: 'endMedication',
        summary: 'Stop giving a medicine',
        params: recordSchemaOf({ medicationId: uuidSchema }),
        response: { 200: medicationReceipt, ...errors },
      },
    },
    async (request, reply) =>
      service.endMedication(
        credential(request, reply),
        request.params.medicationId,
      ),
  );
  app.post(
    '/api/v1/student-health/medications/:medicationId/doses',
    {
      schema: {
        ...shared,
        operationId: 'recordMedicationDose',
        summary: 'Record a dose given, refused or missed',
        params: recordSchemaOf({ medicationId: uuidSchema }),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['at', 'outcome', 'idempotencyKey'],
          properties: {
            at: timestamp,
            outcome,
            note: words(500),
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: { 200: doseReceipt, ...errors },
      },
    },
    async (request, reply) =>
      service.recordDose(
        credential(request, reply),
        request.params.medicationId,
        request.body,
      ),
  );
  app.post(
    '/api/v1/student-health/doses/:doseId/remove',
    {
      schema: {
        ...shared,
        operationId: 'removeMedicationDose',
        summary: 'Take a dose recorded by mistake off the record',
        params: recordSchemaOf({ doseId: uuidSchema }),
        body: recordSchemaOf({ reason: words(500) }),
        response: { 200: doseReceipt, ...errors },
      },
    },
    async (request, reply) =>
      service.removeDose(
        credential(request, reply),
        request.params.doseId,
        request.body.reason,
      ),
  );
}
