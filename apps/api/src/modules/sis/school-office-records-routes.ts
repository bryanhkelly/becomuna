import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  idempotencyKeySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import { createSchoolOfficeRecordsService } from './school-office-records-service.js';
import {
  emergencyContactSchema,
  officeCredential as credential,
  officeErrors as errors,
  officeShared as shared,
} from './school-office-schemas.js';

const text = { type: 'string' } as const;
const bool = { type: 'boolean' } as const;
const name = {
  type: 'string',
  minLength: 1,
  maxLength: 100,
  pattern: '\\S',
} as const;
const phone = { type: 'string', minLength: 7, maxLength: 30 } as const;
const contactReceipt = recordSchemaOf({ contactId: uuidSchema });
const contactFields = {
  operationId: uuidSchema,
  learnerId: uuidSchema,
  givenName: name,
  familyName: name,
  relationship: { ...name, maxLength: 60 },
  phone,
  otherPhone: phone,
  idempotencyKey: idempotencyKeySchema,
} as const;
const required = [
  'operationId',
  'learnerId',
  'givenName',
  'familyName',
  'relationship',
  'phone',
  'idempotencyKey',
] as const;
const order = recordSchemaOf({
  operationId: uuidSchema,
  learnerId: uuidSchema,
  /** Every contact the caller sees, first to call first. */
  contactIds: { type: 'array', minItems: 1, maxItems: 10, items: uuidSchema },
});
const ordered = recordSchemaOf({
  contactIds: { type: 'array', items: uuidSchema },
});

export function registerSchoolOfficeRecordsRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createSchoolOfficeRecordsService(database);
  app.get(
    '/api/v1/me/emergency-contacts',
    {
      schema: {
        ...shared,
        operationId: 'listMyEmergencyContacts',
        summary: 'Who you asked each school to call about a student',
        querystring: recordSchemaOf({ learnerId: uuidSchema }),
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                operationId: uuidSchema,
                operationName: text,
                /** You may also say that a contact collects the student. */
                mayName: bool,
                /** Contacts someone else added; only how many. */
                others: { type: 'integer' },
                items: { type: 'array', items: emergencyContactSchema },
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.myContacts(credential(request, reply), request.query.learnerId),
  );
  app.post(
    '/api/v1/me/emergency-contacts',
    {
      schema: {
        ...shared,
        operationId: 'addMyEmergencyContact',
        summary: 'Ask a school to call someone when no guardian answers',
        body: {
          type: 'object',
          additionalProperties: false,
          required,
          properties: { ...contactFields, mayCollect: bool },
        },
        response: { 200: contactReceipt, ...errors },
      },
    },
    async (request, reply) =>
      service.addContact(credential(request, reply), 'family', request.body),
  );
  app.post(
    '/api/v1/me/emergency-contacts/order',
    {
      schema: {
        ...shared,
        operationId: 'orderMyEmergencyContacts',
        summary: 'Say who a school calls first among the people you added',
        body: order,
        response: { 200: ordered, ...errors },
      },
    },
    async (request, reply) =>
      service.orderContacts(credential(request, reply), 'family', request.body),
  );
  app.post(
    '/api/v1/me/emergency-contacts/:contactId/end',
    {
      schema: {
        ...shared,
        operationId: 'endMyEmergencyContact',
        summary: 'Remove an emergency contact you added, and their pickup',
        params: contactReceipt,
        response: { 200: contactReceipt, ...errors },
      },
    },
    async (request, reply) =>
      service.endContact(
        credential(request, reply),
        'family',
        request.params.contactId,
      ),
  );
  app.post(
    '/api/v1/school-office/emergency-contacts',
    {
      schema: {
        ...shared,
        operationId: 'addEmergencyContact',
        summary: 'Add someone to call about a student',
        body: {
          type: 'object',
          additionalProperties: false,
          required,
          properties: contactFields,
        },
        response: { 200: contactReceipt, ...errors },
      },
    },
    async (request, reply) =>
      service.addContact(credential(request, reply), 'school', request.body),
  );
  app.post(
    '/api/v1/school-office/emergency-contacts/order',
    {
      schema: {
        ...shared,
        operationId: 'orderEmergencyContacts',
        summary: 'Say who to call first about a student',
        body: order,
        response: { 200: ordered, ...errors },
      },
    },
    async (request, reply) =>
      service.orderContacts(credential(request, reply), 'school', request.body),
  );
  app.post(
    '/api/v1/school-office/emergency-contacts/:contactId/end',
    {
      schema: {
        ...shared,
        operationId: 'endEmergencyContact',
        summary: 'Stop calling someone about a student',
        params: contactReceipt,
        response: { 200: contactReceipt, ...errors },
      },
    },
    async (request, reply) =>
      service.endContact(
        credential(request, reply),
        'school',
        request.params.contactId,
      ),
  );
  app.get(
    '/api/v1/school-office/household-candidates',
    {
      schema: {
        ...shared,
        operationId: 'listHouseholdCandidates',
        summary: 'People who may belong in a student’s household',
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId', 'learnerId'],
          properties: {
            operationId: uuidSchema,
            learnerId: uuidSchema,
            search: { type: 'string', maxLength: 100 },
          },
        },
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                personId: uuidSchema,
                givenName: text,
                familyName: text,
                isStudent: bool,
                isMember: bool,
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.householdCandidates(credential(request, reply), request.query),
  );
  app.put(
    '/api/v1/school-office/households/:householdId',
    {
      schema: {
        ...shared,
        operationId: 'saveHousehold',
        summary: 'Save who lives in a household and how to reach it',
        params: recordSchemaOf({ householdId: uuidSchema }),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId', 'name', 'memberIds'],
          properties: {
            operationId: uuidSchema,
            name,
            address: { type: 'string', minLength: 1, maxLength: 300 },
            phone,
            memberIds: {
              type: 'array',
              minItems: 1,
              maxItems: 20,
              items: uuidSchema,
            },
          },
        },
        response: {
          200: recordSchemaOf({ householdId: uuidSchema }),
          ...errors,
        },
      },
    },
    async (request, reply) =>
      service.saveHousehold(
        credential(request, reply),
        request.params.householdId,
        request.body,
      ),
  );
}
