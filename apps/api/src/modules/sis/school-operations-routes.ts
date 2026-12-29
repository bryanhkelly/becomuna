import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  collectionSchemaOf,
  errorSchema,
  idempotencyKeySchema as idempotency,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { createSchoolOperationsService } from './school-operations-service.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

const commandErrors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
} as const;

const operationQuery = {
  type: 'object',
  additionalProperties: false,
  required: ['operationId'],
  properties: { operationId: uuidSchema },
} as const;

const optionalOperationQuery = {
  type: 'object',
  additionalProperties: false,
  properties: { operationId: uuidSchema },
} as const;

const instant = { type: 'string', format: 'date-time' } as const;
const nullableInstant = { ...instant, nullable: true } as const;

export function registerSchoolOperationsRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createSchoolOperationsService(database);

  app.get(
    '/api/v1/field-trips',
    {
      schema: {
        operationId: 'listFieldTrips',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: operationQuery,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              id: uuidSchema,
              title: { type: 'string' },
              destination: { type: 'string' },
              state: { type: 'string' },
              startsAt: nullableInstant,
              endsAt: nullableInstant,
              permissionText: { type: 'string', nullable: true },
              permissionVersion: { type: 'string', nullable: true },
              invited: { type: 'integer' },
              confirmed: { type: 'integer' },
            }),
          ),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.listFieldTrips(
        bearerCredential(request.headers.authorization),
        request.query.operationId,
      ),
  );

  app.get(
    '/api/v1/me/field-trips',
    {
      schema: {
        operationId: 'listMyFieldTrips',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              tripId: uuidSchema,
              participantId: uuidSchema,
              learnerId: uuidSchema,
              givenName: { type: 'string' },
              familyName: { type: 'string' },
              title: { type: 'string' },
              destination: { type: 'string' },
              tripState: { type: 'string' },
              participantState: { type: 'string' },
              startsAt: nullableInstant,
              endsAt: nullableInstant,
              permissionText: { type: 'string', nullable: true },
              permissionVersion: { type: 'string', nullable: true },
              canDecide: { type: 'boolean' },
            }),
          ),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.listMyFieldTrips(bearerCredential(request.headers.authorization)),
  );

  app.get(
    '/api/v1/field-trips/:tripId',
    {
      schema: {
        operationId: 'getFieldTrip',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['tripId'],
          properties: { tripId: uuidSchema },
        },
        response: {
          200: recordSchemaOf({
            id: uuidSchema,
            operationId: uuidSchema,
            title: { type: 'string' },
            destination: { type: 'string' },
            state: { type: 'string' },
            startsAt: nullableInstant,
            endsAt: nullableInstant,
            permissionText: { type: 'string', nullable: true },
            permissionVersion: { type: 'string', nullable: true },
            participants: {
              type: 'array',
              items: recordSchemaOf({
                id: uuidSchema,
                enrollmentId: uuidSchema,
                learnerId: uuidSchema,
                givenName: { type: 'string' },
                familyName: { type: 'string' },
                state: { type: 'string' },
                consentId: { ...uuidSchema, nullable: true },
              }),
            },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.getFieldTrip(
        bearerCredential(request.headers.authorization),
        request.params.tripId,
      ),
  );

  app.post(
    '/api/v1/field-trips',
    {
      schema: {
        operationId: 'proposeFieldTrip',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'operationId',
            'title',
            'destination',
            'startsAt',
            'endsAt',
            'permissionText',
            'permissionVersion',
            'idempotencyKey',
          ],
          properties: {
            operationId: uuidSchema,
            title: { type: 'string', minLength: 1, maxLength: 160 },
            destination: { type: 'string', minLength: 1, maxLength: 200 },
            startsAt: instant,
            endsAt: instant,
            permissionText: { type: 'string', minLength: 1, maxLength: 4000 },
            permissionVersion: { type: 'string', minLength: 1, maxLength: 80 },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: recordSchemaOf({
            tripId: uuidSchema,
            state: { type: 'string' },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.proposeFieldTrip(
        bearerCredential(request.headers.authorization),
        request.body,
      ),
  );

  app.post(
    '/api/v1/field-trips/:tripId/authorization',
    {
      schema: {
        operationId: 'authorizeFieldTrip',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['tripId'],
          properties: { tripId: uuidSchema },
        },
        body: { type: 'object', additionalProperties: false, properties: {} },
        response: {
          200: recordSchemaOf({
            tripId: uuidSchema,
            state: { type: 'string' },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.authorizeFieldTrip(
        bearerCredential(request.headers.authorization),
        request.params.tripId,
      ),
  );

  app.post(
    '/api/v1/field-trips/:tripId/participants',
    {
      schema: {
        operationId: 'inviteFieldTripParticipant',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['tripId'],
          properties: { tripId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['enrollmentId', 'idempotencyKey'],
          properties: { enrollmentId: uuidSchema, idempotencyKey: idempotency },
        },
        response: {
          200: recordSchemaOf({
            participantId: uuidSchema,
            state: { type: 'string' },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.inviteFieldTripParticipant(
        bearerCredential(request.headers.authorization),
        request.params.tripId,
        request.body,
      ),
  );

  app.post(
    '/api/v1/field-trip-participants/:participantId/permission',
    {
      schema: {
        operationId: 'decideFieldTripPermission',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['participantId'],
          properties: { participantId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['decision'],
          properties: {
            decision: { type: 'string', enum: ['granted', 'denied'] },
          },
        },
        response: {
          200: recordSchemaOf({
            participantId: uuidSchema,
            state: { type: 'string' },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.decideFieldTripPermission(
        bearerCredential(request.headers.authorization),
        request.params.participantId,
        request.body.decision,
      ),
  );

  app.post(
    '/api/v1/field-trip-participants/:participantId/attendance',
    {
      schema: {
        operationId: 'recordFieldTripAttendance',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['participantId'],
          properties: { participantId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['state', 'idempotencyKey'],
          properties: {
            state: { type: 'string', enum: ['present', 'absent', 'excused'] },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: recordSchemaOf({
            attendanceId: uuidSchema,
            state: { type: 'string' },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.recordFieldTripAttendance(
        bearerCredential(request.headers.authorization),
        request.params.participantId,
        request.body,
      ),
  );

  app.post(
    '/api/v1/field-trips/:tripId/completion',
    {
      schema: {
        operationId: 'completeFieldTrip',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['tripId'],
          properties: { tripId: uuidSchema },
        },
        body: { type: 'object', additionalProperties: false, properties: {} },
        response: {
          200: recordSchemaOf({
            tripId: uuidSchema,
            state: { type: 'string' },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.completeFieldTrip(
        bearerCredential(request.headers.authorization),
        request.params.tripId,
      ),
  );

  app.get(
    '/api/v1/course-change-classes',
    {
      schema: {
        operationId: 'listCourseChangeClasses',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['learnerId'],
          properties: { learnerId: uuidSchema },
        },
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              classId: uuidSchema,
              classTitle: { type: 'string' },
              programTitle: { type: 'string' },
              placed: { type: 'boolean' },
            }),
          ),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.listCourseChangeClasses(
        bearerCredential(request.headers.authorization),
        request.query.learnerId,
      ),
  );

  app.get(
    '/api/v1/field-trips/:tripId/candidates',
    {
      schema: {
        operationId: 'listFieldTripCandidates',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['tripId'],
          properties: { tripId: uuidSchema },
        },
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              enrollmentId: uuidSchema,
              givenName: { type: 'string' },
              familyName: { type: 'string' },
              programTitle: { type: 'string' },
            }),
          ),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.listFieldTripCandidates(
        bearerCredential(request.headers.authorization),
        request.params.tripId,
      ),
  );

  app.get(
    '/api/v1/releasable-records',
    {
      schema: {
        operationId: 'listReleasableRecords',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: operationQuery,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              issuanceId: uuidSchema,
              kind: { type: 'string' },
              issuedAt: instant,
              learnerName: { type: 'string' },
              recipients: {
                type: 'array',
                items: recordSchemaOf({
                  personId: uuidSchema,
                  name: { type: 'string' },
                  purpose: { type: 'string' },
                }),
              },
            }),
          ),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.listReleasableRecords(
        bearerCredential(request.headers.authorization),
        request.query.operationId,
      ),
  );

  app.get(
    '/api/v1/diploma-candidates',
    {
      schema: {
        operationId: 'listDiplomaCandidates',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: operationQuery,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              decisionId: uuidSchema,
              studentRecordId: uuidSchema,
              studentNumber: { type: 'string' },
              studentName: { type: 'string' },
              decidedAt: instant,
            }),
          ),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.listDiplomaCandidates(
        bearerCredential(request.headers.authorization),
        request.query.operationId,
      ),
  );

  app.get(
    '/api/v1/enrichment-seasons',
    {
      schema: {
        operationId: 'listEnrichmentSeasons',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: optionalOperationQuery,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              programId: uuidSchema,
              title: { type: 'string' },
              blueprintCode: { type: 'string' },
              deploymentId: uuidSchema,
              deploymentName: { type: 'string' },
              classId: uuidSchema,
              classTitle: { type: 'string' },
              registrationOpen: { type: 'boolean' },
              registrationHref: { type: 'string' },
            }),
          ),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.listEnrichmentSeasons(
        bearerCredential(request.headers.authorization),
        request.query.operationId ?? null,
      ),
  );

  app.post(
    '/api/v1/course-change-requests',
    {
      schema: {
        operationId: 'requestCourseChange',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['learnerId', 'kind', 'classId', 'idempotencyKey'],
          properties: {
            learnerId: uuidSchema,
            kind: { type: 'string', enum: ['add', 'drop', 'withdraw'] },
            classId: uuidSchema,
            classEnrollmentId: { ...uuidSchema, nullable: true },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: recordSchemaOf({
            requestId: uuidSchema,
            state: { type: 'string' },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.requestCourseChange(
        bearerCredential(request.headers.authorization),
        request.body,
      ),
  );

  app.get(
    '/api/v1/course-change-requests',
    {
      schema: {
        operationId: 'listCourseChangeRequests',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: operationQuery,
        response: { 200: courseChangeCollection, ...commandErrors },
      },
    },
    async (request) =>
      service.listCourseChanges(
        bearerCredential(request.headers.authorization),
        request.query.operationId,
        false,
      ),
  );

  app.get(
    '/api/v1/me/course-change-requests',
    {
      schema: {
        operationId: 'listMyCourseChangeRequests',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        response: { 200: courseChangeCollection, ...commandErrors },
      },
    },
    async (request) =>
      service.listCourseChanges(
        bearerCredential(request.headers.authorization),
        null,
        true,
      ),
  );

  app.post(
    '/api/v1/course-change-requests/:requestId/guardian-decision',
    {
      schema: {
        operationId: 'decideGuardianCourseChange',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: requestParams,
        body: decisionBody,
        response: {
          200: recordSchemaOf({
            requestId: uuidSchema,
            guardianState: { type: 'string' },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.decideGuardianCourseChange(
        bearerCredential(request.headers.authorization),
        request.params.requestId,
        request.body.decision,
      ),
  );

  app.post(
    '/api/v1/course-change-requests/:requestId/decision',
    {
      schema: {
        operationId: 'decideCourseChange',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: requestParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['decision', 'idempotencyKey'],
          properties: {
            decision: { type: 'string', enum: ['approved', 'declined'] },
            reason: { type: 'string', maxLength: 2000, nullable: true },
            creditMode: {
              type: 'string',
              enum: ['credit', 'noncredit', 'audit'],
            },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: recordSchemaOf({
            requestId: uuidSchema,
            state: { type: 'string' },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.decideCourseChange(
        bearerCredential(request.headers.authorization),
        request.params.requestId,
        request.body,
      ),
  );

  app.post(
    '/api/v1/records-transfer-requests',
    {
      schema: {
        operationId: 'requestRecordsTransfer',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['learnerId', 'destinationName', 'idempotencyKey'],
          properties: {
            operationId: { ...uuidSchema, nullable: true },
            learnerId: uuidSchema,
            destinationName: { type: 'string', minLength: 1, maxLength: 200 },
            destinationEmail: {
              type: 'string',
              maxLength: 320,
              nullable: true,
            },
            lastDay: { type: 'string', format: 'date', nullable: true },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: recordSchemaOf({
            requestId: uuidSchema,
            state: { type: 'string' },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.requestRecordsTransfer(
        bearerCredential(request.headers.authorization),
        request.body,
      ),
  );

  app.get(
    '/api/v1/records-transfer-requests',
    {
      schema: {
        operationId: 'listRecordsTransferRequests',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: operationQuery,
        response: { 200: transferCollection, ...commandErrors },
      },
    },
    async (request) =>
      service.listRecordsTransfers(
        bearerCredential(request.headers.authorization),
        request.query.operationId,
        false,
      ),
  );

  app.get(
    '/api/v1/me/records-transfer-requests',
    {
      schema: {
        operationId: 'listMyRecordsTransferRequests',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        response: { 200: transferCollection, ...commandErrors },
      },
    },
    async (request) =>
      service.listRecordsTransfers(
        bearerCredential(request.headers.authorization),
        null,
        true,
      ),
  );

  app.post(
    '/api/v1/records-transfer-requests/:requestId/handoff',
    {
      schema: {
        operationId: 'completeRecordsTransfer',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: requestParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['transcriptId', 'deliveryMethod', 'receipt'],
          properties: {
            transcriptId: uuidSchema,
            deliveryMethod: { type: 'string', minLength: 1, maxLength: 80 },
            receipt: { type: 'string', minLength: 1, maxLength: 200 },
          },
        },
        response: {
          200: recordSchemaOf({
            requestId: uuidSchema,
            state: { type: 'string' },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.completeRecordsTransfer(
        bearerCredential(request.headers.authorization),
        request.params.requestId,
        request.body,
      ),
  );

  app.get(
    '/api/v1/credential-releases',
    {
      schema: {
        operationId: 'listCredentialReleases',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: operationQuery,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              id: uuidSchema,
              issuanceId: uuidSchema,
              kind: { type: 'string' },
              learnerName: { type: 'string' },
              recipientId: uuidSchema,
              recipientName: { type: 'string' },
              purpose: { type: 'string' },
              state: { type: 'string' },
              expiresAt: nullableInstant,
              createdAt: nullableInstant,
            }),
          ),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.listCredentialReleases(
        bearerCredential(request.headers.authorization),
        request.query.operationId,
      ),
  );

  app.get(
    '/api/v1/me/credential-releases',
    {
      schema: {
        operationId: 'listMyCredentialReleases',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              id: uuidSchema,
              issuanceId: uuidSchema,
              kind: { type: 'string' },
              purpose: { type: 'string' },
              state: { type: 'string' },
              expiresAt: nullableInstant,
              canOpen: { type: 'boolean' },
            }),
          ),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.listMyCredentialReleases(
        bearerCredential(request.headers.authorization),
      ),
  );

  app.post(
    '/api/v1/credential-releases',
    {
      schema: {
        operationId: 'authorizeCredentialRelease',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'issuanceId',
            'recipientId',
            'purpose',
            'expiresAt',
            'idempotencyKey',
          ],
          properties: {
            issuanceId: uuidSchema,
            recipientId: uuidSchema,
            purpose: {
              type: 'string',
              enum: ['transfer', 'learner', 'guardian'],
            },
            expiresAt: instant,
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: recordSchemaOf({
            releaseId: uuidSchema,
            state: { type: 'string' },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.authorizeCredentialRelease(
        bearerCredential(request.headers.authorization),
        request.body,
      ),
  );

  app.post(
    '/api/v1/credential-releases/:releaseId/revocation',
    {
      schema: {
        operationId: 'revokeCredentialRelease',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: releaseParams,
        body: { type: 'object', additionalProperties: false, properties: {} },
        response: {
          200: recordSchemaOf({
            releaseId: uuidSchema,
            state: { type: 'string' },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.revokeCredentialRelease(
        bearerCredential(request.headers.authorization),
        request.params.releaseId,
      ),
  );

  app.post(
    '/api/v1/credential-releases/:releaseId/access',
    {
      schema: {
        operationId: 'openCredentialRelease',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: releaseParams,
        body: { type: 'object', additionalProperties: false, properties: {} },
        response: {
          200: recordSchemaOf({
            releaseId: uuidSchema,
            accessId: uuidSchema,
            kind: { type: 'string' },
            issuedAt: instant,
            issuerName: { type: 'string' },
            snapshot: { type: 'object', additionalProperties: true },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.openCredentialRelease(
        bearerCredential(request.headers.authorization),
        request.params.releaseId,
      ),
  );

  app.get(
    '/api/v1/credential-releases/:releaseId/access',
    {
      schema: {
        operationId: 'listCredentialReleaseAccess',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: releaseParams,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              id: uuidSchema,
              actorId: uuidSchema,
              actorName: { type: 'string' },
              action: { type: 'string' },
              createdAt: nullableInstant,
            }),
          ),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.listCredentialReleaseAccess(
        bearerCredential(request.headers.authorization),
        request.params.releaseId,
      ),
  );

  app.post(
    '/api/v1/guardian-health-updates',
    {
      schema: {
        operationId: 'submitGuardianHealthUpdate',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['learnerId', 'details', 'idempotencyKey'],
          properties: {
            operationId: { ...uuidSchema, nullable: true },
            learnerId: uuidSchema,
            details: { type: 'object', additionalProperties: true },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: recordSchemaOf({
            updateId: uuidSchema,
            state: { type: 'string' },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.submitHealthUpdate(
        bearerCredential(request.headers.authorization),
        request.body,
      ),
  );

  app.get(
    '/api/v1/guardian-health-updates',
    {
      schema: {
        operationId: 'listGuardianHealthUpdates',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: operationQuery,
        response: { 200: healthCollection, ...commandErrors },
      },
    },
    async (request) =>
      service.listHealthUpdates(
        bearerCredential(request.headers.authorization),
        request.query.operationId,
        false,
      ),
  );

  app.get(
    '/api/v1/me/guardian-health-updates',
    {
      schema: {
        operationId: 'listMyGuardianHealthUpdates',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        response: { 200: healthCollection, ...commandErrors },
      },
    },
    async (request) =>
      service.listHealthUpdates(
        bearerCredential(request.headers.authorization),
        null,
        true,
      ),
  );

  app.post(
    '/api/v1/guardian-health-updates/:updateId/decision',
    {
      schema: {
        operationId: 'decideGuardianHealthUpdate',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['updateId'],
          properties: { updateId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['decision'],
          properties: {
            decision: { type: 'string', enum: ['accepted', 'returned'] },
            note: { type: 'string', maxLength: 2000, nullable: true },
          },
        },
        response: {
          200: recordSchemaOf({
            updateId: uuidSchema,
            state: { type: 'string' },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.decideHealthUpdate(
        bearerCredential(request.headers.authorization),
        request.params.updateId,
        request.body,
      ),
  );

  app.get(
    '/api/v1/diplomas',
    {
      schema: {
        operationId: 'listDiplomas',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: operationQuery,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              id: uuidSchema,
              studentRecordId: uuidSchema,
              studentNumber: { type: 'string' },
              studentName: { type: 'string' },
              issuedAt: nullableInstant,
              snapshot: { type: 'object', additionalProperties: true },
              state: { type: 'string' },
            }),
          ),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.listDiplomas(
        bearerCredential(request.headers.authorization),
        request.query.operationId,
      ),
  );

  app.post(
    '/api/v1/diplomas',
    {
      schema: {
        operationId: 'issueDiploma',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['studentRecordId', 'decisionId', 'idempotencyKey'],
          properties: {
            studentRecordId: uuidSchema,
            decisionId: uuidSchema,
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: recordSchemaOf({
            issuanceId: uuidSchema,
            kind: { type: 'string' },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.issueDiploma(
        bearerCredential(request.headers.authorization),
        request.body,
      ),
  );

  app.get(
    '/api/v1/academic-year-studio',
    {
      schema: {
        operationId: 'listAcademicYearStudio',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: operationQuery,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              id: uuidSchema,
              name: { type: 'string' },
              startsOn: { type: 'string' },
              endsOn: { type: 'string' },
              state: { type: 'string' },
              termCount: { type: 'integer' },
              gradingPeriodCount: { type: 'integer' },
            }),
          ),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.listAcademicYears(
        bearerCredential(request.headers.authorization),
        request.query.operationId,
      ),
  );

  app.post(
    '/api/v1/school-grading-periods',
    {
      schema: {
        operationId: 'createSchoolGradingPeriod',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'operationId',
            'termId',
            'code',
            'title',
            'startsOn',
            'endsOn',
            'idempotencyKey',
          ],
          properties: {
            operationId: uuidSchema,
            termId: uuidSchema,
            code: { type: 'string', minLength: 1, maxLength: 40 },
            title: { type: 'string', minLength: 1, maxLength: 200 },
            startsOn: { type: 'string', format: 'date' },
            endsOn: { type: 'string', format: 'date' },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: recordSchemaOf({ periodId: uuidSchema }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.createSchoolGradingPeriod(
        bearerCredential(request.headers.authorization),
        request.body,
      ),
  );

  app.post(
    '/api/v1/academic-years/:yearId/activation',
    {
      schema: {
        operationId: 'activateAcademicYear',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['yearId'],
          properties: { yearId: uuidSchema },
        },
        body: { type: 'object', additionalProperties: false, properties: {} },
        response: {
          200: recordSchemaOf({
            yearId: uuidSchema,
            state: { type: 'string' },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.activateAcademicYear(
        bearerCredential(request.headers.authorization),
        request.params.yearId,
      ),
  );

  app.post(
    '/api/v1/diplomas/:issuanceId/revocation',
    {
      schema: {
        operationId: 'revokeDiploma',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['issuanceId'],
          properties: { issuanceId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['reason', 'idempotencyKey'],
          properties: {
            reason: { type: 'string', minLength: 1, maxLength: 400 },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: recordSchemaOf({
            issuanceId: uuidSchema,
            state: { type: 'string' },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.revokeDiploma(
        bearerCredential(request.headers.authorization),
        request.params.issuanceId,
        request.body,
      ),
  );

  app.get(
    '/api/v1/website-inquiries',
    {
      schema: {
        operationId: 'listWebsiteInquiries',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: operationQuery,
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              id: uuidSchema,
              submittedAt: nullableInstant,
              name: { type: 'string' },
              email: { type: 'string' },
              message: { type: 'string' },
              kind: { type: 'string' },
            }),
          ),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.listWebsiteInquiries(
        bearerCredential(request.headers.authorization),
        request.query.operationId,
      ),
  );

  app.get(
    '/api/v1/public/websites/:hostname/inquiry-forms',
    {
      schema: {
        operationId: 'listPublicWebsiteInquiryForms',
        tags: ['SIS'],
        security: [],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['hostname'],
          properties: {
            hostname: { type: 'string', minLength: 4, maxLength: 253 },
          },
        },
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                formId: uuidSchema,
                versionId: uuidSchema,
                kind: { type: 'string' },
                consentText: { type: 'string', nullable: true },
              }),
            },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.listPublicWebsiteInquiryForms(request.params.hostname),
  );

  app.post(
    '/api/v1/public/websites/:hostname/inquiries',
    {
      schema: {
        operationId: 'submitPublicWebsiteInquiry',
        tags: ['SIS'],
        security: [],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['hostname'],
          properties: {
            hostname: { type: 'string', minLength: 4, maxLength: 253 },
          },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'formId',
            'versionId',
            'name',
            'email',
            'message',
            'idempotencyKey',
          ],
          properties: {
            formId: uuidSchema,
            versionId: uuidSchema,
            name: { type: 'string', minLength: 1, maxLength: 160 },
            email: { type: 'string', minLength: 3, maxLength: 200 },
            message: { type: 'string', minLength: 1, maxLength: 4000 },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: recordSchemaOf({
            id: uuidSchema,
            submittedAt: nullableInstant,
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.submitPublicWebsiteInquiry(request.params.hostname, request.body),
  );

  app.get(
    '/api/v1/public/websites/:hostname/enrichment-seasons',
    {
      schema: {
        operationId: 'listPublicEnrichmentSeasons',
        tags: ['SIS'],
        security: [],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['hostname'],
          properties: {
            hostname: { type: 'string', minLength: 4, maxLength: 253 },
          },
        },
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                programId: uuidSchema,
                title: { type: 'string' },
                blueprintCode: { type: 'string' },
                deploymentId: uuidSchema,
                deploymentName: { type: 'string' },
                classId: uuidSchema,
                classTitle: { type: 'string' },
                registrationOpen: { type: 'boolean' },
                registrationHref: { type: 'string' },
              }),
            },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.listPublicEnrichmentSeasons(request.params.hostname),
  );

  app.get(
    '/api/v1/me/favorite-sites',
    {
      schema: {
        operationId: 'listMyFavoriteSites',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                siteId: uuidSchema,
                siteName: { type: 'string' },
                organizationName: { type: 'string' },
              }),
            },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.listMyFavoriteSites(
        bearerCredential(request.headers.authorization),
      ),
  );

  app.get(
    '/api/v1/me/related-sites',
    {
      schema: {
        operationId: 'listMyRelatedSites',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                siteId: uuidSchema,
                siteName: { type: 'string' },
                organizationName: { type: 'string' },
                relationship: {
                  type: 'string',
                  enum: ['current', 'pending', 'on_record', 'past'],
                  description:
                    'current: enrolled there. pending: applied or waiting for a place. on_record: a school there has a record of the person. past: completed, withdrew or transferred.',
                },
              }),
            },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.listMyRelatedSites(
        bearerCredential(request.headers.authorization),
      ),
  );

  const homeSite = {
    anyOf: [
      recordSchemaOf({
        siteId: uuidSchema,
        siteName: { type: 'string' },
        organizationName: { type: 'string' },
      }),
      { type: 'null' },
    ],
  } as const;

  app.get(
    '/api/v1/me/home-sites',
    {
      schema: {
        operationId: 'listMyHomeSites',
        summary: 'Read the home church or community of the person and children',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                personId: uuidSchema,
                givenName: { type: 'string' },
                familyName: { type: 'string' },
                isSelf: { type: 'boolean' },
                home: homeSite,
              }),
            },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.listMyHomeSites(bearerCredential(request.headers.authorization)),
  );

  app.get(
    '/api/v1/me/home-site-choices',
    {
      schema: {
        operationId: 'searchHomeSites',
        summary: 'Find a church or community to choose as home',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['query'],
          properties: {
            query: { type: 'string', minLength: 3, maxLength: 100 },
          },
        },
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                siteId: uuidSchema,
                siteName: { type: 'string' },
                organizationName: { type: 'string' },
                locality: { anyOf: [{ type: 'string' }, { type: 'null' }] },
              }),
            },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.searchHomeSites(
        bearerCredential(request.headers.authorization),
        request.query.query,
      ),
  );

  app.put(
    '/api/v1/me/home-sites/:personId',
    {
      schema: {
        operationId: 'setHomeSite',
        summary: 'Set, change or clear a home church or community',
        description:
          'For the person or a child they enroll. The site is not told who chose it; it sees only a number in its participation report.',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['personId'],
          properties: { personId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['siteId'],
          properties: { siteId: { anyOf: [uuidSchema, { type: 'null' }] } },
        },
        response: {
          200: recordSchemaOf({
            personId: uuidSchema,
            siteId: { anyOf: [uuidSchema, { type: 'null' }] },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.setHomeSite(
        bearerCredential(request.headers.authorization),
        request.params.personId,
        request.body.siteId,
      ),
  );

  app.post(
    '/api/v1/me/favorite-sites/:siteId',
    {
      schema: {
        operationId: 'setMyFavoriteSite',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['siteId'],
          properties: { siteId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['favorite'],
          properties: { favorite: { type: 'boolean' } },
        },
        response: {
          200: recordSchemaOf({
            siteId: uuidSchema,
            favorite: { type: 'boolean' },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.setMyFavoriteSite(
        bearerCredential(request.headers.authorization),
        request.params.siteId,
        request.body.favorite,
      ),
  );

  app.get(
    '/api/v1/me/site-contact-shares',
    {
      schema: {
        operationId: 'listMySiteContactShares',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                id: uuidSchema,
                siteId: uuidSchema,
                siteName: { type: 'string' },
                purpose: { type: 'string' },
                state: { type: 'string' },
              }),
            },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.listMySiteContactShares(
        bearerCredential(request.headers.authorization),
      ),
  );

  app.post(
    '/api/v1/me/site-contact-shares',
    {
      schema: {
        operationId: 'decideMySiteContactShare',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['siteId', 'purpose', 'decision', 'idempotencyKey'],
          properties: {
            siteId: uuidSchema,
            purpose: {
              type: 'string',
              enum: ['enrollment', 'family_contact', 'staff_contact'],
            },
            decision: { type: 'string', enum: ['granted', 'revoked'] },
            shareId: { ...uuidSchema, nullable: true },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: recordSchemaOf({
            shareId: uuidSchema,
            state: { type: 'string' },
          }),
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.decideMySiteContactShare(
        bearerCredential(request.headers.authorization),
        request.body,
      ),
  );
}

const requestParams = {
  type: 'object',
  additionalProperties: false,
  required: ['requestId'],
  properties: { requestId: uuidSchema },
} as const;

const releaseParams = {
  type: 'object',
  additionalProperties: false,
  required: ['releaseId'],
  properties: { releaseId: uuidSchema },
} as const;

const decisionBody = {
  type: 'object',
  additionalProperties: false,
  required: ['decision'],
  properties: {
    decision: { type: 'string', enum: ['approved', 'declined'] },
  },
} as const;

const courseChangeCollection = collectionSchemaOf(
  recordSchemaOf({
    id: uuidSchema,
    learnerId: uuidSchema,
    givenName: { type: 'string' },
    familyName: { type: 'string' },
    kind: { type: 'string' },
    classId: uuidSchema,
    classEnrollmentId: { ...uuidSchema, nullable: true },
    classTitle: { type: 'string' },
    guardianState: { type: 'string' },
    state: { type: 'string' },
    canApprove: { type: 'boolean' },
    createdAt: nullableInstant,
  }),
);

const transferCollection = collectionSchemaOf(
  recordSchemaOf({
    id: uuidSchema,
    learnerId: uuidSchema,
    givenName: { type: 'string' },
    familyName: { type: 'string' },
    destinationName: { type: 'string' },
    destinationEmail: { type: 'string', nullable: true },
    lastDay: { type: 'string', nullable: true },
    state: { type: 'string' },
    transcriptId: { ...uuidSchema, nullable: true },
    transcripts: {
      type: 'array',
      items: recordSchemaOf({ id: uuidSchema, issuedAt: instant }),
    },
    createdAt: nullableInstant,
  }),
);

const healthCollection = collectionSchemaOf(
  recordSchemaOf({
    id: uuidSchema,
    learnerId: uuidSchema,
    givenName: { type: 'string' },
    familyName: { type: 'string' },
    details: {},
    state: { type: 'string' },
    createdAt: nullableInstant,
    decisionNote: { type: 'string', nullable: true },
  }),
);
