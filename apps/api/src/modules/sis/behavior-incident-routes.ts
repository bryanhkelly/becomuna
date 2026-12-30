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
import { contactMethods, contactOutcomes } from './school-office-service.js';
import {
  incidentActions,
  incidentCategories,
  incidentStates,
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
const receipt = recordSchemaOf({ incidentId: uuidSchema });
const category = { type: 'string', enum: incidentCategories } as const;
const action = { type: 'string', enum: incidentActions } as const;
const nullableAction = {
  type: 'string',
  enum: [...incidentActions, null],
  nullable: true,
} as const;
const state = { type: 'string', enum: incidentStates } as const;

/** What happened, what was done and whether the family was told. */
export function registerBehaviorIncidentRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createStudentCareRecordsService(database);
  app.get(
    '/api/v1/behavior-incidents',
    {
      schema: {
        ...shared,
        operationId: 'listBehaviorIncidents',
        summary: 'Behavior incidents, newest first',
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId'],
          properties: {
            ...page,
            view: { type: 'string', enum: ['open', 'all'], default: 'open' },
          },
        },
        response: {
          200: recordSchemaOf({
            total: count,
            items: {
              type: 'array',
              items: recordSchemaOf({
                incidentId: uuidSchema,
                learnerId: uuidSchema,
                givenName: text,
                familyName: text,
                occurredAt: timestamp,
                category,
                state,
                lastAction: nullableAction,
                familyReached: bool,
                reportedByName: text,
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.incidents(credential(request, reply), request.query),
  );
  app.get(
    '/api/v1/behavior-incidents/students',
    {
      schema: {
        ...shared,
        operationId: 'findBehaviorStudents',
        summary: 'Enrolled students an incident can be about',
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId'],
          properties: { operationId: uuidSchema, search: page.search },
        },
        response: {
          200: recordSchemaOf({
            items: { type: 'array', items: recordSchemaOf(studentName) },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.behaviorStudents(credential(request, reply), request.query),
  );
  app.get(
    '/api/v1/behavior-incidents/:incidentId',
    {
      schema: {
        ...shared,
        operationId: 'getBehaviorIncident',
        summary: 'One incident with its actions and family contacts',
        params: recordSchemaOf({ incidentId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            incidentId: uuidSchema,
            learnerId: uuidSchema,
            occurredAt: timestamp,
            category,
            state,
            description: text,
            place: nullableText,
            /** Earlier incidents of this student. */ earlier: count,
            guardians,
            entries: {
              type: 'array',
              items: recordSchemaOf({
                entryId: uuidSchema,
                recordedAt: timestamp,
                kind: { type: 'string', enum: ['action', 'contact'] },
                action: nullableAction,
                startsOn: nullableDay,
                endsOn: nullableDay,
                contactName: nullableText,
                method: {
                  type: 'string',
                  enum: [...contactMethods, null],
                  nullable: true,
                },
                outcome: {
                  type: 'string',
                  enum: [...contactOutcomes, null],
                  nullable: true,
                },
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
      service.incident(credential(request, reply), request.params.incidentId),
  );
  app.post(
    '/api/v1/behavior-incidents',
    {
      schema: {
        ...shared,
        operationId: 'recordBehaviorIncident',
        summary: 'Record what one student did',
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'operationId',
            'learnerId',
            'occurredAt',
            'category',
            'description',
            'idempotencyKey',
          ],
          properties: {
            operationId: uuidSchema,
            learnerId: uuidSchema,
            occurredAt: timestamp,
            category,
            place: words(120),
            description: words(4000),
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: { 200: receipt, ...errors },
      },
    },
    async (request, reply) =>
      service.recordIncident(credential(request, reply), request.body),
  );
  app.post(
    '/api/v1/behavior-incidents/:incidentId/actions',
    {
      schema: {
        ...shared,
        operationId: 'addIncidentAction',
        summary: 'Record what the school did about an incident',
        params: recordSchemaOf({ incidentId: uuidSchema }),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['action', 'idempotencyKey'],
          properties: {
            action,
            startsOn: day,
            endsOn: day,
            note: words(2000),
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: { 200: recordSchemaOf({ entryId: uuidSchema }), ...errors },
      },
    },
    async (request, reply) =>
      service.addEntry(credential(request, reply), request.params.incidentId, {
        kind: 'action',
        ...request.body,
      }),
  );
  app.post(
    '/api/v1/behavior-incidents/:incidentId/contacts',
    {
      schema: {
        ...shared,
        operationId: 'addIncidentContact',
        summary: 'Record a family contact about an incident',
        params: recordSchemaOf({ incidentId: uuidSchema }),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['contactName', 'method', 'outcome', 'idempotencyKey'],
          properties: {
            contactName: words(200),
            method: { type: 'string', enum: contactMethods },
            outcome: { type: 'string', enum: contactOutcomes },
            note: words(2000),
            idempotencyKey: idempotencyKeySchema,
          },
        },
        response: { 200: recordSchemaOf({ entryId: uuidSchema }), ...errors },
      },
    },
    async (request, reply) =>
      service.addEntry(credential(request, reply), request.params.incidentId, {
        kind: 'contact',
        ...request.body,
      }),
  );
  app.post(
    '/api/v1/behavior-incidents/:incidentId/resolve',
    {
      schema: {
        ...shared,
        operationId: 'resolveBehaviorIncident',
        summary: 'Finish an incident after an action is recorded',
        params: recordSchemaOf({ incidentId: uuidSchema }),
        response: { 200: receipt, ...errors },
      },
    },
    async (request, reply) =>
      service.finishIncident(
        credential(request, reply),
        request.params.incidentId,
        'resolved',
        null,
      ),
  );
  app.post(
    '/api/v1/behavior-incidents/:incidentId/remove',
    {
      schema: {
        ...shared,
        operationId: 'removeBehaviorIncident',
        summary: 'Take an incident recorded by mistake off the record',
        params: recordSchemaOf({ incidentId: uuidSchema }),
        body: recordSchemaOf({ reason: words(500) }),
        response: { 200: receipt, ...errors },
      },
    },
    async (request, reply) =>
      service.finishIncident(
        credential(request, reply),
        request.params.incidentId,
        'closed',
        request.body.reason,
      ),
  );
}
