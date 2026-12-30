import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  collectionSchemaOf,
  idempotencyKeySchema,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import {
  emergencyContactSchema,
  officeCredential as credential,
  officeErrors as errors,
  officeShared as shared,
} from './school-office-schemas.js';
import {
  attendanceStates,
  codeStates,
  contactMethods,
  contactOutcomes,
  createSchoolOfficeService,
  officeEntryKinds,
  officeReasons,
  officeStatuses,
  officeViews,
} from './school-office-service.js';
import { alertKinds } from './student-care-records-service.js';

const text = { type: 'string' } as const;
const nullableText = { ...text, nullable: true } as const;
const bool = { type: 'boolean' } as const;
const count = { type: 'integer' } as const;
const date = { type: 'string', format: 'date' } as const;
const nullableDate = { ...date, nullable: true } as const;
const timestamp = { type: 'string', format: 'date-time' } as const;
const note = { type: 'string', minLength: 1, maxLength: 500 } as const;
const kind = { type: 'string', enum: officeEntryKinds } as const;
const reason = { type: 'string', enum: officeReasons } as const;
const method = { type: 'string', enum: contactMethods } as const;
const outcome = { type: 'string', enum: contactOutcomes } as const;
const nullableAttendance = {
  type: 'string',
  enum: [...attendanceStates, null],
  nullable: true,
} as const;
const codeReceipt = recordSchemaOf({ codeId: uuidSchema });
/** Without a date, the day it is at the school. */
const dayQuery = {
  type: 'object',
  additionalProperties: false,
  required: ['operationId'],
  properties: { operationId: uuidSchema, date },
} as const;
const entryReceipt = recordSchemaOf({
  entryId: uuidSchema,
  attendanceState: nullableAttendance,
});

export function registerSchoolOfficeRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createSchoolOfficeService(database);
  app.get(
    '/api/v1/school-office/summary',
    {
      schema: {
        ...shared,
        operationId: 'getSchoolOfficeSummary',
        summary: 'How many students are here, away or need a call on one day',
        querystring: dayQuery,
        response: {
          200: recordSchemaOf({
            date,
            timezone: text,
            enrolled: count,
            here: count,
            leftEarly: count,
            away: count,
            followUp: count,
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.summary(credential(request, reply), request.query),
  );
  app.get(
    '/api/v1/school-office/students',
    {
      schema: {
        ...shared,
        operationId: 'listSchoolOfficeStudents',
        summary: 'Find enrolled students and where each one is on one day',
        querystring: {
          ...pageQuerySchema,
          required: ['operationId'],
          properties: {
            ...pageQuerySchema.properties,
            operationId: uuidSchema,
            date,
            view: { type: 'string', enum: officeViews },
            search: { type: 'string', maxLength: 100 },
            enrollmentId: uuidSchema,
          },
        },
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              enrollmentId: uuidSchema,
              learnerId: uuidSchema,
              givenName: text,
              familyName: text,
              studentNumber: nullableText,
              gradeLevel: nullableText,
              programName: text,
              attendanceState: nullableAttendance,
              status: { type: 'string', enum: officeStatuses },
              needsFollowUp: bool,
              lastEntryKind: {
                type: 'string',
                enum: [...officeEntryKinds, null],
                nullable: true,
              },
              lastEntryAt: { ...timestamp, nullable: true },
              contactAttempts: count,
            }),
          ),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.students(credential(request, reply), request.query),
  );
  app.get(
    '/api/v1/school-office/students/:enrollmentId',
    {
      schema: {
        ...shared,
        operationId: 'getSchoolOfficeStudent',
        summary: 'Who to call, who may collect the student, and the day so far',
        params: recordSchemaOf({ enrollmentId: uuidSchema }),
        querystring: dayQuery,
        response: {
          200: recordSchemaOf({
            /** Only the alerts health staff chose to show the desk. */
            healthAlerts: {
              type: 'array',
              items: recordSchemaOf({
                alertId: uuidSchema,
                kind: { type: 'string', enum: alertKinds },
                name: text,
                instructions: nullableText,
                severe: bool,
              }),
            },
            leavesAlone: bool,
            releaseStopped: bool,
            classTime: {
              ...recordSchemaOf({
                scheduledMinutes: count,
                missedMinutes: count,
              }),
              nullable: true,
            },
            collectors: {
              type: 'array',
              items: recordSchemaOf({
                authorizationId: uuidSchema,
                givenName: text,
                familyName: text,
                relationship: nullableText,
              }),
            },
            guardians: {
              type: 'array',
              items: recordSchemaOf({
                personId: uuidSchema,
                givenName: text,
                familyName: text,
                phone: nullableText,
                email: nullableText,
              }),
            },
            emergencyContacts: { type: 'array', items: emergencyContactSchema },
            households: {
              type: 'array',
              items: recordSchemaOf({
                householdId: uuidSchema,
                name: text,
                address: nullableText,
                phone: nullableText,
                members: {
                  type: 'array',
                  items: recordSchemaOf({
                    personId: uuidSchema,
                    givenName: text,
                    familyName: text,
                  }),
                },
              }),
            },
            siblings: {
              type: 'array',
              items: recordSchemaOf({
                enrollmentId: uuidSchema,
                givenName: text,
                familyName: text,
                gradeLevel: nullableText,
                status: { type: 'string', enum: officeStatuses },
                /** Collectors of this student who may also take the sibling. */
                release: {
                  type: 'array',
                  items: recordSchemaOf({
                    authorizationId: uuidSchema,
                    siblingAuthorizationId: uuidSchema,
                  }),
                },
              }),
            },
            entries: {
              type: 'array',
              items: recordSchemaOf({
                entryId: uuidSchema,
                kind,
                occurredAt: timestamp,
                reason,
                excused: bool,
                code: nullableText,
                note: nullableText,
                collectorName: nullableText,
                recordedByName: text,
              }),
            },
            contacts: {
              type: 'array',
              items: recordSchemaOf({
                contactId: uuidSchema,
                recordedAt: timestamp,
                guardianName: nullableText,
                emergencyContactName: nullableText,
                method,
                outcome,
                note: nullableText,
                recordedByName: text,
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.student(
        credential(request, reply),
        request.params.enrollmentId,
        request.query,
      ),
  );
  app.post(
    '/api/v1/school-office/entries',
    {
      schema: {
        ...shared,
        operationId: 'recordSchoolOfficeEntry',
        summary: 'Sign a student in late or out early',
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'enrollmentId',
            'kind',
            'occurredAt',
            'reason',
            'excused',
            'idempotencyKey',
          ],
          properties: {
            enrollmentId: uuidSchema,
            kind,
            occurredAt: timestamp,
            reason,
            excused: bool,
            note,
            /** Who collects the student; needed unless they are an adult. */
            authorizationId: uuidSchema,
            /** The school's own code; it must agree with `excused`. */
            codeId: uuidSchema,
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: { 200: entryReceipt, ...errors },
      },
    },
    async (request, reply) =>
      service.recordEntry(credential(request, reply), request.body),
  );
  app.post(
    '/api/v1/school-office/entries/group',
    {
      schema: {
        ...shared,
        operationId: 'recordSchoolOfficeGroup',
        summary: 'Sign several students in or out together, or none of them',
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'students',
            'kind',
            'occurredAt',
            'reason',
            'excused',
            'idempotencyKey',
          ],
          properties: {
            students: {
              type: 'array',
              minItems: 1,
              maxItems: 10,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['enrollmentId'],
                properties: {
                  enrollmentId: uuidSchema,
                  /** Each student's own permission for the collector. */
                  authorizationId: uuidSchema,
                },
              },
            },
            kind,
            occurredAt: timestamp,
            reason,
            excused: bool,
            note,
            codeId: uuidSchema,
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                enrollmentId: uuidSchema,
                entryId: uuidSchema,
                attendanceState: nullableAttendance,
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.recordGroup(credential(request, reply), request.body),
  );
  app.post(
    '/api/v1/school-office/entries/:entryId/void',
    {
      schema: {
        ...shared,
        operationId: 'voidSchoolOfficeEntry',
        summary: 'Remove the last sign-in or sign-out of a day',
        params: recordSchemaOf({ entryId: uuidSchema }),
        body: recordSchemaOf({ reason: note }),
        response: { 200: entryReceipt, ...errors },
      },
    },
    async (request, reply) =>
      service.voidEntry(
        credential(request, reply),
        request.params.entryId,
        request.body.reason,
      ),
  );
  app.post(
    '/api/v1/school-office/absence-contacts',
    {
      schema: {
        ...shared,
        operationId: 'recordAbsenceContact',
        summary: 'Record an attempt to reach a family about an absence',
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'enrollmentId',
            'date',
            'method',
            'outcome',
            'idempotencyKey',
          ],
          properties: {
            enrollmentId: uuidSchema,
            date,
            /** Left out for someone else, whom the note then names. */
            guardianId: uuidSchema,
            emergencyContactId: uuidSchema,
            method,
            outcome,
            note,
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: { 200: recordSchemaOf({ contactId: uuidSchema }), ...errors },
      },
    },
    async (request, reply) =>
      service.recordContact(credential(request, reply), request.body),
  );
  app.get(
    '/api/v1/school-office/attendance-codes',
    {
      schema: {
        ...shared,
        operationId: 'listAttendanceCodes',
        summary: "The school's own attendance codes in use",
        querystring: recordSchemaOf({ operationId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                codeId: uuidSchema,
                code: text,
                name: text,
                state: { type: 'string', enum: codeStates },
                excused: bool,
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.codes(credential(request, reply), request.query.operationId),
  );
  app.post(
    '/api/v1/school-office/attendance-codes',
    {
      schema: {
        ...shared,
        operationId: 'createAttendanceCode',
        summary: 'Add an attendance code',
        body: recordSchemaOf({
          operationId: uuidSchema,
          code: { type: 'string', pattern: '^[A-Za-z0-9]{1,4}$' },
          name: { type: 'string', minLength: 1, maxLength: 60, pattern: '\\S' },
          state: { type: 'string', enum: codeStates },
          excused: bool,
          idempotencyKey: idempotencyKeySchema,
        }),
        response: { 200: codeReceipt, ...errors },
      },
    },
    async (request, reply) =>
      service.createCode(credential(request, reply), request.body),
  );
  app.post(
    '/api/v1/school-office/attendance-codes/:codeId/retire',
    {
      schema: {
        ...shared,
        operationId: 'retireAttendanceCode',
        summary: 'Stop offering an attendance code; past days keep it',
        params: codeReceipt,
        response: { 200: codeReceipt, ...errors },
      },
    },
    async (request, reply) =>
      service.retireCode(credential(request, reply), request.params.codeId),
  );
  app.get(
    '/api/v1/school-office/attendance-concerns',
    {
      schema: {
        ...shared,
        operationId: 'listAttendanceConcerns',
        summary:
          'Students who have missed a twentieth or more of their enrolled days',
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId'],
          properties: {
            operationId: uuidSchema,
            limit: pageQuerySchema.properties.limit,
          },
        },
        response: {
          200: recordSchemaOf({
            from: nullableDate,
            to: nullableDate,
            total: count,
            items: {
              type: 'array',
              items: recordSchemaOf({
                enrollmentId: uuidSchema,
                learnerId: uuidSchema,
                givenName: text,
                familyName: text,
                gradeLevel: nullableText,
                /** Days school was held for the student. */
                enrolledDays: count,
                /** Of those, days nobody marked; not counted as missed. */
                unmarkedDays: count,
                missedDays: count,
                excusedDays: count,
                lateDays: count,
                unexcusedLateDays: count,
                level: {
                  type: 'string',
                  enum: ['severe', 'chronic', 'at_risk'],
                },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.concerns(credential(request, reply), request.query),
  );
}
