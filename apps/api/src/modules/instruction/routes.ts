import type { FastifyInstance } from 'fastify';
import { bearerCredential } from '../../foundation/identity.js';
import {
  collectionSchemaOf,
  errorSchema,
  pageQuerySchema,
  uuidSchema,
} from '../../foundation/http.js';
import { createInstructionService } from './service.js';
import { registerRoomSupervisionRoutes } from './room-supervision-routes.js';
import { registerClassDateRoutes } from './class-dates-routes.js';
import { registerClassRoomMeasures } from './class-room-measures.js';
import { registerSessionRoomRoutes } from './session-room-routes.js';
import { registerSessionStaffRoutes } from './session-staff-routes.js';
import {
  acceptedClashes,
  registerClassScheduleRoutes,
} from './class-schedule-routes.js';
import { registerLearningHoursRoutes } from './learning-hours-routes.js';
import { registerSessionAttendanceReadRoutes } from './attendance-history-routes.js';
import type { Database } from '../../foundation/database.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

const classroomStateSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'runId',
    'occurrenceId',
    'classId',
    'state',
    'role',
    'participantId',
    'connectionId',
    'handRaisedAt',
    'raisedHands',
    'planned',
    'openConnectionCount',
    'pairingExpiresAt',
    'sites',
    'connections',
    'activities',
    'media',
    'playback',
  ],
  properties: {
    runId: uuidSchema,
    occurrenceId: uuidSchema,
    classId: uuidSchema,
    state: { type: 'string' },
    role: { type: 'string' },
    participantId: { ...uuidSchema, nullable: true },
    connectionId: { ...uuidSchema, nullable: true },
    handRaisedAt: { type: 'string', nullable: true },
    raisedHands: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['connectionId', 'name', 'mediaIdentity', 'raisedAt'],
        properties: {
          connectionId: { ...uuidSchema, nullable: true },
          name: { type: 'string' },
          mediaIdentity: { type: 'string', nullable: true },
          raisedAt: { type: 'string' },
        },
      },
    },
    planned: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'sessionActivityId',
          'title',
          'kind',
          'instructions',
          'assetId',
          'releasedAt',
        ],
        properties: {
          sessionActivityId: uuidSchema,
          title: { type: 'string' },
          kind: { type: 'string' },
          instructions: { type: 'string' },
          assetId: { ...uuidSchema, nullable: true },
          releasedAt: { type: 'string', nullable: true },
        },
      },
    },
    openConnectionCount: { type: 'integer', nullable: true },
    pairingExpiresAt: { type: 'string', nullable: true },
    media: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['assetId', 'title', 'contentType'],
        properties: {
          assetId: uuidSchema,
          title: { type: 'string' },
          contentType: { type: 'string' },
        },
      },
    },
    playback: {
      type: 'object',
      nullable: true,
      additionalProperties: false,
      required: [
        'assetId',
        'title',
        'positionSeconds',
        'sequence',
        'occurredAt',
        'serverTime',
        'playing',
      ],
      properties: {
        assetId: uuidSchema,
        title: { type: 'string' },
        positionSeconds: { type: 'number' },
        sequence: { type: 'integer' },
        occurredAt: { type: 'string' },
        serverTime: { type: 'string' },
        playing: { type: 'boolean' },
      },
    },
    sites: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'name', 'personalAllowed', 'allowedCategories'],
        properties: {
          id: uuidSchema,
          name: { type: 'string' },
          personalAllowed: { type: 'boolean' },
          allowedCategories: { type: 'array', items: { type: 'string' } },
        },
      },
    },
    connections: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'id',
          'participantId',
          'connectedAt',
          'lastContactAt',
          'recentlySeen',
          'handRaisedAt',
          'deviceType',
        ],
        properties: {
          id: uuidSchema,
          participantId: uuidSchema,
          connectedAt: { type: 'string' },
          lastContactAt: { type: 'string', nullable: true },
          recentlySeen: { type: 'boolean' },
          handRaisedAt: { type: 'string', nullable: true },
          deviceType: { type: 'string' },
        },
      },
    },
    activities: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'id',
          'title',
          'body',
          'releasedAt',
          'closedAt',
          'resultsShown',
          'responseId',
          'responseCount',
          'options',
          'pollResults',
        ],
        properties: {
          id: uuidSchema,
          title: { type: 'string' },
          body: { type: 'string' },
          releasedAt: { type: 'string' },
          closedAt: { type: 'string', nullable: true },
          resultsShown: { type: 'boolean' },
          responseId: { ...uuidSchema, nullable: true },
          responseCount: { type: 'integer', nullable: true },
          options: { type: 'array', items: { type: 'string' } },
          pollResults: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['option', 'count'],
              properties: {
                option: { type: 'string' },
                count: { type: 'integer' },
              },
            },
          },
        },
      },
    },
  },
} as const;

const presenceBody = {
  type: 'object',
  additionalProperties: false,
  required: ['enrollmentId', 'presenceId'],
  properties: {
    enrollmentId: uuidSchema,
    presenceId: uuidSchema,
  },
} as const;

const attendanceBody = {
  type: 'object',
  additionalProperties: false,
  required: ['revisionId', 'state'],
  properties: {
    revisionId: uuidSchema,
    expectedHead: { ...uuidSchema, nullable: true },
    state: {
      type: 'string',
      enum: ['present', 'absent', 'late', 'excused', 'partial'],
    },
    runId: { ...uuidSchema, nullable: true },
    explanation: {
      type: 'string',
      minLength: 1,
      maxLength: 2000,
      nullable: true,
    },
  },
} as const;

const collection = collectionSchemaOf({
  type: 'object',
  additionalProperties: true,
} as const);

const classCollection = {
  ...collection,
  properties: {
    ...collection.properties,
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'id',
          'title',
          'state',
          'deliveryMode',
          'startsAt',
          'endsAt',
          'timezone',
        ],
        properties: {
          id: uuidSchema,
          title: { type: 'string' },
          state: { type: 'string' },
          deliveryMode: { type: 'string' },
          startsAt: { type: 'string', format: 'date-time', nullable: true },
          endsAt: { type: 'string', format: 'date-time', nullable: true },
          timezone: { type: 'string', nullable: true },
        },
      },
    },
  },
} as const;

const rosterCollection = {
  ...collection,
  properties: {
    ...collection.properties,
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'id',
          'personId',
          'givenName',
          'familyName',
          'state',
          'creditMode',
        ],
        properties: {
          id: uuidSchema,
          personId: uuidSchema,
          givenName: { type: 'string' },
          familyName: { type: 'string' },
          state: { type: 'string' },
          creditMode: { type: 'string' },
        },
      },
    },
  },
} as const;

const scheduleCollection = {
  ...collection,
  properties: {
    ...collection.properties,
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'id',
          'state',
          'deliveryMode',
          'title',
          'startsAt',
          'endsAt',
          'actualStart',
          'actualEnd',
          'timezone',
          'place',
        ],
        properties: {
          id: uuidSchema,
          state: { type: 'string' },
          deliveryMode: { type: 'string' },
          place: {
            type: 'string',
            enum: ['in_person', 'online', null],
            nullable: true,
            description:
              'Where the session is. Null when the class has not said.',
          },
          title: { type: 'string', nullable: true },
          startsAt: { type: 'string', format: 'date-time', nullable: true },
          endsAt: { type: 'string', format: 'date-time', nullable: true },
          actualStart: { type: 'string', format: 'date-time', nullable: true },
          actualEnd: { type: 'string', format: 'date-time', nullable: true },
          timezone: { type: 'string', nullable: true },
        },
      },
    },
  },
} as const;

const supervisionCollection = {
  ...collection,
  properties: {
    ...collection.properties,
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'id',
          'blockId',
          'operationId',
          'role',
          'spaceName',
          'startsAt',
          'endsAt',
          'assignedAt',
          'releasedAt',
          'timezone',
        ],
        properties: {
          id: uuidSchema,
          blockId: uuidSchema,
          operationId: uuidSchema,
          role: { type: 'string' },
          spaceName: { type: 'string' },
          startsAt: { type: 'string', format: 'date-time' },
          endsAt: { type: 'string', format: 'date-time' },
          assignedAt: { type: 'string', format: 'date-time' },
          releasedAt: { type: 'string', format: 'date-time', nullable: true },
          timezone: { type: 'string', nullable: true },
        },
      },
    },
  },
} as const;

const participantCollection = {
  ...collection,
  properties: {
    ...collection.properties,
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'enrollmentId', 'personId', 'givenName', 'familyName'],
        properties: {
          id: uuidSchema,
          enrollmentId: uuidSchema,
          personId: uuidSchema,
          givenName: { type: 'string' },
          familyName: { type: 'string' },
        },
      },
    },
  },
} as const;

const sessionActivityPlanSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['occurrenceId', 'items'],
  properties: {
    occurrenceId: uuidSchema,
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'sessionActivityId',
          'activityId',
          'title',
          'kind',
          'position',
        ],
        properties: {
          sessionActivityId: uuidSchema,
          activityId: uuidSchema,
          title: { type: 'string' },
          kind: { type: 'string' },
          position: { type: 'integer', minimum: 1 },
        },
      },
    },
  },
} as const;

const supervisionBlockRosterCollection = {
  ...collection,
  properties: {
    ...collection.properties,
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'enrollmentId',
          'personId',
          'givenName',
          'familyName',
          'onSite',
          'departure',
        ],
        properties: {
          enrollmentId: uuidSchema,
          personId: uuidSchema,
          givenName: { type: 'string' },
          familyName: { type: 'string' },
          presenceId: { ...uuidSchema, nullable: true },
          arrivedAt: { type: 'string', format: 'date-time', nullable: true },
          onSite: { type: 'boolean' },
          // A verified adult leaves on their own; anyone else is released to
          // a verified collector through authorizeLearnerCheckout.
          departure: { type: 'string', enum: ['self', 'release_required'] },
        },
      },
    },
  },
} as const;

const sessionSupervisionSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'occurrenceId',
    'eventId',
    'deliveryMode',
    'startsAt',
    'endsAt',
    'room',
    'blockId',
    'supervisionRequired',
    'canManage',
  ],
  properties: {
    occurrenceId: uuidSchema,
    eventId: uuidSchema,
    deliveryMode: { type: 'string' },
    startsAt: { type: 'string', format: 'date-time' },
    endsAt: { type: 'string', format: 'date-time' },
    room: {
      type: 'object',
      nullable: true,
      additionalProperties: false,
      required: ['spaceId', 'name'],
      properties: { spaceId: uuidSchema, name: { type: 'string' } },
    },
    blockId: { ...uuidSchema, nullable: true },
    supervisionRequired: { type: 'boolean' },
    canManage: { type: 'boolean' },
  },
} as const;

const supervisionBlockStaffCollection = {
  ...collection,
  properties: {
    ...collection.properties,
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'supervisionStaffId',
          'personId',
          'givenName',
          'familyName',
          'role',
          'assignedAt',
          'releasedAt',
          'dutyState',
          'replacesId',
          'isActor',
        ],
        properties: {
          supervisionStaffId: uuidSchema,
          personId: uuidSchema,
          givenName: { type: 'string' },
          familyName: { type: 'string' },
          role: { type: 'string', enum: ['primary', 'backup', 'additional'] },
          assignedAt: { type: 'string', format: 'date-time' },
          releasedAt: { type: 'string', format: 'date-time', nullable: true },
          dutyState: { type: 'string', nullable: true },
          replacesId: { ...uuidSchema, nullable: true },
          isActor: { type: 'boolean' },
        },
      },
    },
  },
} as const;

const supervisionStaffCandidateCollection = {
  ...collection,
  properties: {
    ...collection.properties,
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'staffAssignmentId',
          'personId',
          'givenName',
          'familyName',
          'staffRole',
        ],
        properties: {
          staffAssignmentId: uuidSchema,
          personId: uuidSchema,
          givenName: { type: 'string' },
          familyName: { type: 'string' },
          staffRole: { type: 'string' },
        },
      },
    },
  },
} as const;

const facilitatedSessionSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'id',
    'classId',
    'runId',
    'state',
    'title',
    'startsAt',
    'endsAt',
    'actualStart',
    'actualEnd',
    'operationId',
    'siteId',
    'timezone',
  ],
  properties: {
    id: uuidSchema,
    classId: uuidSchema,
    runId: { ...uuidSchema, nullable: true },
    state: { type: 'string' },
    title: { type: 'string' },
    startsAt: { type: 'string', format: 'date-time' },
    endsAt: { type: 'string', format: 'date-time' },
    actualStart: { type: 'string', format: 'date-time', nullable: true },
    actualEnd: { type: 'string', format: 'date-time', nullable: true },
    operationId: uuidSchema,
    siteId: { ...uuidSchema, nullable: true },
    timezone: { type: 'string', nullable: true },
  },
} as const;

const facilitatedSessionCollection = {
  ...collection,
  properties: {
    ...collection.properties,
    items: {
      type: 'array',
      items: facilitatedSessionSchema,
    },
  },
} as const;

const staffedSessionSchema = {
  ...facilitatedSessionSchema,
  required: [...facilitatedSessionSchema.required, 'deliveryMode'],
  properties: {
    ...facilitatedSessionSchema.properties,
    deliveryMode: { type: 'string' },
  },
} as const;

export function registerInstructionRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  registerSessionAttendanceReadRoutes(app, database);
  registerLearningHoursRoutes(app, database);
  registerClassScheduleRoutes(app, database);
  registerClassDateRoutes(app, database);
  registerRoomSupervisionRoutes(app, database);
  registerSessionRoomRoutes(app, database);
  registerSessionStaffRoutes(app, database);
  registerClassRoomMeasures(app, database);
  const service = createInstructionService(database);
  app.post(
    '/api/v1/organizations/:organizationId/operations/:operationId/staff-assignments',
    {
      schema: {
        operationId: 'placeOperationStaff',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'operationId'],
          properties: { organizationId: uuidSchema, operationId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['assignmentId', 'personId', 'role', 'validFrom'],
          properties: {
            assignmentId: uuidSchema,
            personId: uuidSchema,
            role: {
              type: 'string',
              enum: [
                'teacher',
                'instructor',
                'facilitator',
                'tutor',
                'assistant',
                'grader',
              ],
            },
            validFrom: { type: 'string', format: 'date-time' },
            validTo: { type: 'string', format: 'date-time', nullable: true },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['assignmentId', 'operationId'],
            properties: { assignmentId: uuidSchema, operationId: uuidSchema },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const path = request.params;
      return service.placeOperationStaff(
        bearerCredential(request.headers.authorization),
        path,
        request.body,
      );
    },
  );

  app.post(
    '/api/v1/organizations/:organizationId/operations/:operationId/staff-assignments/:assignmentId/end',
    {
      schema: {
        operationId: 'endOperationStaffPlacement',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId', 'operationId', 'assignmentId'],
          properties: {
            organizationId: uuidSchema,
            operationId: uuidSchema,
            assignmentId: uuidSchema,
          },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['validTo'],
          properties: { validTo: { type: 'string', format: 'date-time' } },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['assignmentId', 'operationId'],
            properties: { assignmentId: uuidSchema, operationId: uuidSchema },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const path = request.params;
      return service.endOperationStaff(
        bearerCredential(request.headers.authorization),
        path,
        request.body,
      );
    },
  );

  app.get(
    '/api/v1/teaching-classes',
    {
      schema: {
        operationId: 'listTeachingClasses',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: {
          200: classCollection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
        },
      },
    },
    async (request) =>
      service.teaching(
        bearerCredential(request.headers.authorization),
        request.query,
      ),
  );
  app.get(
    '/api/v1/learning-classes',
    {
      schema: {
        operationId: 'listLearningClasses',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: {
          200: classCollection,
          400: errorSchema,
          401: errorSchema,
        },
      },
    },
    async (request) =>
      service.learning(
        bearerCredential(request.headers.authorization),
        request.query,
      ),
  );
  app.get(
    '/api/v1/classes/:classId/roster',
    {
      schema: {
        operationId: 'getClassRoster',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: rosterCollection,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params;
      return service.roster(
        bearerCredential(request.headers.authorization),
        params.classId,
        request.query,
      );
    },
  );
  app.get(
    '/api/v1/classes/:classId/schedule',
    {
      schema: {
        operationId: 'getClassSchedule',
        querystring: pageQuerySchema,
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        response: {
          200: scheduleCollection,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params;
      return service.schedule(
        bearerCredential(request.headers.authorization),
        params.classId,
        request.query,
      );
    },
  );
  app.post(
    '/api/v1/session-participants/:participantId/attendance',
    {
      schema: {
        operationId: 'recordSessionAttendance',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['participantId'],
          properties: { participantId: uuidSchema },
        },
        body: attendanceBody,
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['participantId', 'revisionId', 'state'],
            properties: {
              participantId: uuidSchema,
              revisionId: uuidSchema,
              state: { type: 'string' },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params;
      return service.recordAttendance(
        bearerCredential(request.headers.authorization),
        params.participantId,
        request.body,
      );
    },
  );

  app.get(
    '/api/v1/class-sessions/:occurrenceId/supervision',
    {
      schema: {
        operationId: 'getSessionSupervision',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['occurrenceId'],
          properties: { occurrenceId: uuidSchema },
        },
        response: {
          200: sessionSupervisionSchema,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const { occurrenceId } = request.params;
      return service.sessionSupervision(
        bearerCredential(request.headers.authorization),
        occurrenceId,
      );
    },
  );

  app.get(
    '/api/v1/supervision-blocks/:blockId/staff',
    {
      schema: {
        operationId: 'listSupervisionBlockStaff',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['blockId'],
          properties: { blockId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: supervisionBlockStaffCollection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const { blockId } = request.params;
      return service.supervisionBlockStaff(
        bearerCredential(request.headers.authorization),
        blockId,
        request.query,
      );
    },
  );

  app.get(
    '/api/v1/supervision-blocks/:blockId/staff-candidates',
    {
      schema: {
        operationId: 'listSupervisionStaffCandidates',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['blockId'],
          properties: { blockId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: supervisionStaffCandidateCollection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const { blockId } = request.params;
      return service.supervisionStaffCandidates(
        bearerCredential(request.headers.authorization),
        blockId,
        request.query,
      );
    },
  );

  app.get(
    '/api/v1/supervision-blocks/:blockId/presence/roster',
    {
      schema: {
        operationId: 'listSupervisionBlockPresenceRoster',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['blockId'],
          properties: { blockId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: supervisionBlockRosterCollection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const { blockId } = request.params;
      return service.supervisionBlockPresenceRoster(
        bearerCredential(request.headers.authorization),
        blockId,
        request.query,
      );
    },
  );

  app.post(
    '/api/v1/supervision-blocks/:blockId/presence/check-in',
    {
      schema: {
        operationId: 'checkInRoomPresence',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['blockId'],
          properties: { blockId: uuidSchema },
        },
        body: presenceBody,
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['presenceId', 'blockId', 'enrollmentId', 'state'],
            properties: {
              presenceId: uuidSchema,
              blockId: uuidSchema,
              enrollmentId: uuidSchema,
              state: { type: 'string', enum: ['present'] },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params;
      return service.recordPresence(
        bearerCredential(request.headers.authorization),
        params.blockId,
        request.body,
        false,
      );
    },
  );

  app.post(
    '/api/v1/supervision-blocks/:blockId/presence/check-out',
    {
      schema: {
        operationId: 'checkOutRoomPresence',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['blockId'],
          properties: { blockId: uuidSchema },
        },
        body: presenceBody,
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['presenceId', 'blockId', 'enrollmentId', 'state'],
            properties: {
              presenceId: uuidSchema,
              blockId: uuidSchema,
              enrollmentId: uuidSchema,
              state: { type: 'string', enum: ['departed'] },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params;
      return service.recordPresence(
        bearerCredential(request.headers.authorization),
        params.blockId,
        request.body,
        true,
      );
    },
  );
  app.get(
    '/api/v1/supervision-assignments',
    {
      schema: {
        operationId: 'listMySupervisionAssignments',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: {
          200: supervisionCollection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
        },
      },
    },
    async (request) =>
      service.supervision(
        bearerCredential(request.headers.authorization),
        request.query,
      ),
  );
  registerInstructionDeliveryRoutes(app, database);
}

/** WS-00 registers this only after the scoped forward migration is accepted. */
export function registerInstructionDeliveryRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createInstructionService(database);
  app.post(
    '/api/v1/class-sessions/:occurrenceId/open',
    {
      schema: {
        operationId: 'openInstructionalSession',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['occurrenceId'],
          properties: { occurrenceId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['runId'],
          properties: {
            runId: uuidSchema,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['runId', 'occurrenceId'],
            properties: { runId: uuidSchema, occurrenceId: uuidSchema },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { occurrenceId } = request.params;
      const body = request.body;
      return service.openDelivery(
        bearerCredential(request.headers.authorization),
        occurrenceId,
        body.runId,
      );
    },
  );

  app.post(
    '/api/v1/class-sessions/:occurrenceId/finish',
    {
      schema: {
        operationId: 'finishInstructionalSession',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['occurrenceId'],
          properties: { occurrenceId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['runId', 'eventId', 'requestId'],
          properties: {
            runId: uuidSchema,
            eventId: uuidSchema,
            requestId: uuidSchema,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['runId', 'occurrenceId'],
            properties: { runId: uuidSchema, occurrenceId: uuidSchema },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { occurrenceId } = request.params;
      const body = request.body;
      return service.finishDelivery(
        bearerCredential(request.headers.authorization),
        occurrenceId,
        body,
      );
    },
  );

  app.post(
    '/api/v1/supervision-blocks/:blockId/handoff',
    {
      schema: {
        operationId: 'acceptRoomHandoff',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['blockId'],
          properties: { blockId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'outgoingId',
            'incomingId',
            'newPrimaryId',
            'eventId',
            'requestId',
            'reason',
          ],
          properties: {
            outgoingId: uuidSchema,
            incomingId: uuidSchema,
            newPrimaryId: uuidSchema,
            eventId: uuidSchema,
            requestId: uuidSchema,
            reason: { type: 'string', minLength: 1, maxLength: 1000 },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['primaryAssignmentId', 'blockId'],
            properties: {
              primaryAssignmentId: uuidSchema,
              blockId: uuidSchema,
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { blockId } = request.params;
      const body = request.body;
      return service.acceptHandoff(
        bearerCredential(request.headers.authorization),
        blockId,
        body,
      );
    },
  );
  app.post(
    '/api/v1/classes/:classId/staff-assignments',
    {
      schema: {
        operationId: 'assignClassStaff',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['personId', 'assignmentId', 'role', 'validFrom'],
          properties: {
            personId: uuidSchema,
            assignmentId: uuidSchema,
            role: {
              type: 'string',
              enum: [
                'teacher',
                'instructor',
                'facilitator',
                'tutor',
                'assistant',
                'grader',
              ],
            },
            validFrom: { type: 'string', format: 'date-time' },
            validTo: { type: 'string', format: 'date-time', nullable: true },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['assignmentId', 'classId'],
            properties: { assignmentId: uuidSchema, classId: uuidSchema },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { classId } = request.params;
      return service.assignClassStaff(
        bearerCredential(request.headers.authorization),
        classId,
        request.body,
      );
    },
  );

  app.post(
    '/api/v1/classes/:classId/sessions',
    {
      schema: {
        operationId: 'scheduleClassOccurrence',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['classId'],
          properties: { classId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['occurrenceId', 'eventId', 'title', 'startsAt', 'endsAt'],
          properties: {
            occurrenceId: uuidSchema,
            eventId: uuidSchema,
            // The school's own calendar when none is named.
            calendarId: uuidSchema,
            title: { type: 'string', minLength: 1, maxLength: 250 },
            startsAt: { type: 'string', format: 'date-time' },
            endsAt: { type: 'string', format: 'date-time' },
            acceptedClashes,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['occurrenceId', 'classId', 'eventId'],
            properties: {
              occurrenceId: uuidSchema,
              classId: uuidSchema,
              eventId: uuidSchema,
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { classId } = request.params;
      return service.scheduleOccurrence(
        bearerCredential(request.headers.authorization),
        classId,
        request.body,
      );
    },
  );

  app.post(
    '/api/v1/class-sessions/:occurrenceId/room-reservations',
    {
      schema: {
        operationId: 'reserveInstructionRoom',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['occurrenceId'],
          properties: { occurrenceId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['spaceId', 'reservationId'],
          properties: {
            spaceId: uuidSchema,
            reservationId: uuidSchema,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['reservationId', 'occurrenceId', 'spaceId'],
            properties: {
              reservationId: uuidSchema,
              occurrenceId: uuidSchema,
              spaceId: uuidSchema,
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { occurrenceId } = request.params;
      return service.reserveRoom(
        bearerCredential(request.headers.authorization),
        occurrenceId,
        request.body,
      );
    },
  );
  app.post(
    '/api/v1/class-sessions/:occurrenceId/reschedule',
    {
      schema: {
        operationId: 'rescheduleClassOccurrence',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['occurrenceId'],
          properties: { occurrenceId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['expectedStart', 'expectedEnd', 'startsAt', 'endsAt'],
          properties: {
            expectedStart: { type: 'string', format: 'date-time' },
            expectedEnd: { type: 'string', format: 'date-time' },
            startsAt: { type: 'string', format: 'date-time' },
            endsAt: { type: 'string', format: 'date-time' },
            acceptedClashes,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['occurrenceId', 'state'],
            properties: {
              occurrenceId: uuidSchema,
              state: { type: 'string', enum: ['scheduled'] },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { occurrenceId } = request.params;
      return service.changeOccurrence(
        bearerCredential(request.headers.authorization),
        occurrenceId,
        request.body,
        false,
      );
    },
  );

  app.post(
    '/api/v1/class-sessions/:occurrenceId/cancel',
    {
      schema: {
        operationId: 'cancelClassOccurrence',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['occurrenceId'],
          properties: { occurrenceId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['expectedStart', 'expectedEnd'],
          properties: {
            expectedStart: { type: 'string', format: 'date-time' },
            expectedEnd: { type: 'string', format: 'date-time' },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['occurrenceId', 'state'],
            properties: {
              occurrenceId: uuidSchema,
              state: { type: 'string', enum: ['cancelled'] },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { occurrenceId } = request.params;
      return service.changeOccurrence(
        bearerCredential(request.headers.authorization),
        occurrenceId,
        request.body,
        true,
      );
    },
  );

  app.post(
    '/api/v1/supervision-blocks',
    {
      schema: {
        operationId: 'createSupervisionBlock',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['blockId', 'eventId', 'spaceId'],
          properties: {
            blockId: uuidSchema,
            eventId: uuidSchema,
            spaceId: uuidSchema,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['blockId', 'eventId', 'spaceId'],
            properties: {
              blockId: uuidSchema,
              eventId: uuidSchema,
              spaceId: uuidSchema,
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) =>
      service.createSupervisionBlock(
        bearerCredential(request.headers.authorization),
        request.body,
      ),
  );

  app.post(
    '/api/v1/supervision-blocks/:blockId/staff-assignments',
    {
      schema: {
        operationId: 'assignSupervisionStaff',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['blockId'],
          properties: { blockId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['assignmentId', 'personId', 'supervisionStaffId', 'role'],
          properties: {
            assignmentId: uuidSchema,
            personId: uuidSchema,
            supervisionStaffId: uuidSchema,
            role: {
              type: 'string',
              enum: ['primary', 'backup', 'additional'],
            },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['supervisionStaffId', 'blockId', 'role'],
            properties: {
              supervisionStaffId: uuidSchema,
              blockId: uuidSchema,
              role: { type: 'string' },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { blockId } = request.params;
      return service.assignSupervisionStaff(
        bearerCredential(request.headers.authorization),
        blockId,
        request.body,
      );
    },
  );

  app.post(
    '/api/v1/supervision-assignments/:supervisionStaffId/duty',
    {
      schema: {
        operationId: 'recordSupervisionDuty',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['supervisionStaffId'],
          properties: { supervisionStaffId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['eventId', 'requestId', 'action'],
          properties: {
            eventId: uuidSchema,
            requestId: uuidSchema,
            action: { type: 'string', enum: ['check_in', 'check_out'] },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['eventId', 'supervisionStaffId', 'action'],
            properties: {
              eventId: uuidSchema,
              supervisionStaffId: uuidSchema,
              action: { type: 'string' },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { supervisionStaffId } = request.params;
      return service.recordSupervisionDuty(
        bearerCredential(request.headers.authorization),
        supervisionStaffId,
        request.body,
      );
    },
  );

  app.post(
    '/api/v1/class-runs/:runId/activities',
    {
      schema: {
        operationId: 'releaseInstructionActivity',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['runId'],
          properties: { runId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['releaseId', 'eventId', 'requestId', 'prompt'],
          properties: {
            releaseId: uuidSchema,
            sessionActivityId: { ...uuidSchema, nullable: true },
            eventId: uuidSchema,
            requestId: uuidSchema,
            prompt: {},
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['releaseId', 'runId'],
            properties: { releaseId: uuidSchema, runId: uuidSchema },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { runId } = request.params;
      return service.releaseActivity(
        bearerCredential(request.headers.authorization),
        runId,
        request.body,
      );
    },
  );

  app.post(
    '/api/v1/activity-releases/:releaseId/responses',
    {
      schema: {
        operationId: 'recordInstructionActivityResponse',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['releaseId'],
          properties: { releaseId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'participantId',
            'responseId',
            'submissionId',
            'response',
            'assisted',
          ],
          properties: {
            participantId: uuidSchema,
            responseId: uuidSchema,
            submissionId: uuidSchema,
            response: {},
            assisted: { type: 'boolean' },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['responseId', 'releaseId', 'participantId'],
            properties: {
              responseId: uuidSchema,
              releaseId: uuidSchema,
              participantId: uuidSchema,
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { releaseId } = request.params;
      return service.recordActivityResponse(
        bearerCredential(request.headers.authorization),
        releaseId,
        request.body,
      );
    },
  );

  app.post(
    '/api/v1/class-runs/:runId/participants/:participantId/participation',
    {
      schema: {
        operationId: 'recordInstructionParticipation',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['runId', 'participantId'],
          properties: { runId: uuidSchema, participantId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['evidenceId', 'kind'],
          properties: {
            evidenceId: uuidSchema,
            kind: {
              type: 'string',
              enum: ['observed', 'check_in', 'check_out', 'assisted'],
            },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['evidenceId', 'runId', 'participantId', 'kind'],
            properties: {
              evidenceId: uuidSchema,
              runId: uuidSchema,
              participantId: uuidSchema,
              kind: { type: 'string' },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const params = request.params;
      return service.recordParticipation(
        bearerCredential(request.headers.authorization),
        params.runId,
        params.participantId,
        request.body,
      );
    },
  );

  app.post(
    '/api/v1/sites/:siteId/devices',
    {
      schema: {
        operationId: 'registerInstructionDevice',
        tags: ['Instruction'],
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
          required: ['deviceId', 'deviceKey', 'label', 'category', 'managed'],
          properties: {
            deviceId: uuidSchema,
            deviceKey: { type: 'string', minLength: 16, maxLength: 1024 },
            label: { type: 'string', minLength: 1, maxLength: 250 },
            category: { type: 'string', minLength: 1, maxLength: 100 },
            managed: { type: 'boolean' },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['deviceId', 'siteId', 'state'],
            properties: {
              deviceId: uuidSchema,
              siteId: uuidSchema,
              state: { type: 'string', enum: ['active'] },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { siteId } = request.params;
      return service.registerDevice(
        bearerCredential(request.headers.authorization),
        siteId,
        request.body,
      );
    },
  );

  const siteParams = {
    type: 'object',
    additionalProperties: false,
    required: ['siteId'],
    properties: { siteId: uuidSchema },
  } as const;
  const deviceErrors = {
    400: errorSchema,
    401: errorSchema,
    403: errorSchema,
    404: errorSchema,
    409: errorSchema,
    422: errorSchema,
    503: errorSchema,
  } as const;
  const deviceState = {
    type: 'string',
    enum: ['active', 'suspended', 'retired'],
  } as const;
  const nullableInstant = {
    type: ['string', 'null'],
    format: 'date-time',
  } as const;

  app.get(
    '/api/v1/sites/:siteId/devices',
    {
      schema: {
        operationId: 'listSiteDevices',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: siteParams,
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['siteId', 'items'],
            properties: {
              siteId: uuidSchema,
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: [
                    'deviceId',
                    'label',
                    'category',
                    'managed',
                    'state',
                    'registeredAt',
                    'lastSeenAt',
                    'openConnections',
                  ],
                  properties: {
                    deviceId: uuidSchema,
                    label: { type: 'string' },
                    category: { type: 'string' },
                    managed: { type: 'boolean' },
                    state: deviceState,
                    registeredAt: { type: 'string', format: 'date-time' },
                    lastSeenAt: nullableInstant,
                    openConnections: { type: 'integer', minimum: 0 },
                  },
                },
              },
            },
          },
          ...deviceErrors,
        },
      },
    },
    async (request) => {
      const { siteId } = request.params;
      return service.listSiteDevices(
        bearerCredential(request.headers.authorization),
        siteId,
      );
    },
  );

  app.post(
    '/api/v1/sites/:siteId/devices/:deviceId/state',
    {
      schema: {
        operationId: 'setSiteDeviceState',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['siteId', 'deviceId'],
          properties: { siteId: uuidSchema, deviceId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['state'],
          properties: { state: deviceState },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['siteId', 'deviceId', 'state'],
            properties: {
              siteId: uuidSchema,
              deviceId: uuidSchema,
              state: deviceState,
            },
          },
          ...deviceErrors,
        },
      },
    },
    async (request) => {
      const { siteId, deviceId } = request.params;
      return service.setSiteDeviceState(
        bearerCredential(request.headers.authorization),
        siteId,
        deviceId,
        request.body.state,
      );
    },
  );

  const policySchema = {
    type: 'object',
    additionalProperties: false,
    required: [
      'policyId',
      'revision',
      'sharedDeviceRequired',
      'managedAssessmentsRequired',
      'idleTimeoutMinutes',
      'allowedCategories',
      'approvedBy',
      'validFrom',
    ],
    properties: {
      policyId: uuidSchema,
      revision: { type: 'integer', minimum: 1 },
      sharedDeviceRequired: { type: 'boolean' },
      managedAssessmentsRequired: { type: 'boolean' },
      idleTimeoutMinutes: { type: 'integer', minimum: 1 },
      allowedCategories: { type: 'array', items: { type: 'string' } },
      approvedBy: uuidSchema,
      validFrom: { type: 'string', format: 'date-time' },
    },
  } as const;

  app.get(
    '/api/v1/sites/:siteId/device-policy',
    {
      schema: {
        operationId: 'getSiteDevicePolicy',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: siteParams,
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['siteId', 'policy'],
            properties: {
              siteId: uuidSchema,
              policy: { anyOf: [policySchema, { type: 'null' }] },
            },
          },
          ...deviceErrors,
        },
      },
    },
    async (request) => {
      const { siteId } = request.params;
      return service.readSiteDevicePolicy(
        bearerCredential(request.headers.authorization),
        siteId,
      );
    },
  );

  app.put(
    '/api/v1/sites/:siteId/device-policy',
    {
      schema: {
        operationId: 'setSiteDevicePolicy',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: siteParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'policyId',
            'expectedRevision',
            'sharedDeviceRequired',
            'managedAssessmentsRequired',
            'idleTimeoutMinutes',
            'allowedCategories',
          ],
          properties: {
            policyId: uuidSchema,
            expectedRevision: { type: 'integer', minimum: 0 },
            sharedDeviceRequired: { type: 'boolean' },
            managedAssessmentsRequired: { type: 'boolean' },
            idleTimeoutMinutes: { type: 'integer', minimum: 1, maximum: 1440 },
            allowedCategories: {
              type: 'array',
              minItems: 1,
              maxItems: 20,
              uniqueItems: true,
              items: { type: 'string', minLength: 1, maxLength: 100 },
            },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['siteId', 'policyId', 'revision'],
            properties: {
              siteId: uuidSchema,
              policyId: uuidSchema,
              revision: { type: 'integer', minimum: 1 },
            },
          },
          ...deviceErrors,
        },
      },
    },
    async (request) => {
      const { siteId } = request.params;
      return service.setSiteDevicePolicy(
        bearerCredential(request.headers.authorization),
        siteId,
        request.body,
      );
    },
  );

  app.post(
    '/api/v1/class-runs/:runId/pairing',
    {
      schema: {
        operationId: 'openInstructionDevicePairing',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['runId'],
          properties: { runId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['pairingToken'],
          properties: {
            pairingToken: { type: 'string', minLength: 16, maxLength: 1024 },
            ttlSeconds: {
              type: 'integer',
              minimum: 30,
              maximum: 3600,
            },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['runId', 'expiresInSeconds'],
            properties: {
              runId: uuidSchema,
              expiresInSeconds: { type: 'integer' },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { runId } = request.params;
      return service.setPairing(
        bearerCredential(request.headers.authorization),
        runId,
        request.body,
      );
    },
  );

  app.post(
    '/api/v1/class-runs/:runId/device-connections',
    {
      schema: {
        operationId: 'pairInstructionDevice',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['runId'],
          properties: { runId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'participantId',
            'connectionId',
            'clientId',
            'deviceId',
            'deviceKey',
            'pairingToken',
          ],
          properties: {
            participantId: uuidSchema,
            connectionId: uuidSchema,
            clientId: uuidSchema,
            deviceId: uuidSchema,
            deviceKey: { type: 'string', minLength: 16, maxLength: 1024 },
            pairingToken: { type: 'string', minLength: 16, maxLength: 1024 },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['connectionId', 'runId', 'participantId', 'state'],
            properties: {
              connectionId: uuidSchema,
              runId: uuidSchema,
              participantId: uuidSchema,
              state: { type: 'string', enum: ['connected'] },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { runId } = request.params;
      return service.pairDevice(
        bearerCredential(request.headers.authorization),
        runId,
        request.body,
      );
    },
  );

  app.post(
    '/api/v1/session-device-connections/:connectionId/disconnect',
    {
      schema: {
        operationId: 'disconnectInstructionDevice',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['connectionId'],
          properties: { connectionId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['connectionId', 'state'],
            properties: {
              connectionId: uuidSchema,
              state: { type: 'string', enum: ['disconnected'] },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { connectionId } = request.params;
      return service.disconnectDevice(
        bearerCredential(request.headers.authorization),
        connectionId,
      );
    },
  );

  app.get(
    '/api/v1/room-presence/:presenceId/release-collectors',
    {
      schema: {
        operationId: 'listLearnerReleaseCollectors',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['presenceId'],
          properties: { presenceId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['items'],
            properties: {
              items: {
                type: 'array',
                maxItems: 50,
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: [
                    'authorizationId',
                    'collectorId',
                    'givenName',
                    'familyName',
                    'relationship',
                  ],
                  properties: {
                    authorizationId: uuidSchema,
                    collectorId: uuidSchema,
                    givenName: { type: 'string' },
                    familyName: { type: 'string' },
                    relationship: { type: 'string', nullable: true },
                  },
                },
              },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const { presenceId } = request.params;
      return service.presenceReleaseCollectors(
        bearerCredential(request.headers.authorization),
        presenceId,
      );
    },
  );

  app.post(
    '/api/v1/room-presence/:presenceId/authorized-checkout',
    {
      schema: {
        operationId: 'authorizeLearnerCheckout',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['collectorId', 'authorizationId', 'eventId'],
          properties: {
            collectorId: uuidSchema,
            authorizationId: uuidSchema,
            eventId: uuidSchema,
          },
        },
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['presenceId'],
          properties: { presenceId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['presenceId', 'eventId', 'state'],
            properties: {
              presenceId: uuidSchema,
              eventId: uuidSchema,
              state: { type: 'string', enum: ['departed'] },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { presenceId } = request.params;
      return service.checkoutPresence(
        bearerCredential(request.headers.authorization),
        presenceId,
        request.body,
      );
    },
  );

  app.get(
    '/api/v1/class-sessions/:occurrenceId',
    {
      schema: {
        operationId: 'getStaffedClassSession',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        description:
          'One class session, for the teachers, instructors and facilitators on its staff.',
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['occurrenceId'],
          properties: { occurrenceId: uuidSchema },
        },
        response: {
          200: staffedSessionSchema,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.staffedSession(
        bearerCredential(request.headers.authorization),
        request.params.occurrenceId,
      );
    },
  );

  app.get(
    '/api/v1/class-sessions/:occurrenceId/participants',
    {
      schema: {
        operationId: 'listInstructionSessionParticipants',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['occurrenceId'],
          properties: { occurrenceId: uuidSchema },
        },
        querystring: pageQuerySchema,
        response: {
          200: participantCollection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const { occurrenceId } = request.params;
      return service.participants(
        bearerCredential(request.headers.authorization),
        occurrenceId,
        request.query,
      );
    },
  );

  app.get(
    '/api/v1/class-sessions/:occurrenceId/activity-plan',
    {
      schema: {
        operationId: 'getSessionActivityPlan',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['occurrenceId'],
          properties: { occurrenceId: uuidSchema },
        },
        response: {
          200: sessionActivityPlanSchema,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const { occurrenceId } = request.params;
      return service.sessionActivityPlan(
        bearerCredential(request.headers.authorization),
        occurrenceId,
      );
    },
  );

  app.put(
    '/api/v1/class-sessions/:occurrenceId/activity-plan',
    {
      schema: {
        operationId: 'setSessionActivityPlan',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['occurrenceId'],
          properties: { occurrenceId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['activityIds'],
          properties: {
            activityIds: {
              type: 'array',
              minItems: 1,
              items: uuidSchema,
            },
          },
        },
        response: {
          200: sessionActivityPlanSchema,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { occurrenceId } = request.params;
      const body = request.body;
      return service.setSessionActivityPlan(
        bearerCredential(request.headers.authorization),
        occurrenceId,
        body.activityIds,
      );
    },
  );

  app.post(
    '/api/v1/class-sessions/:occurrenceId/activity-plan/sync',
    {
      schema: {
        operationId: 'syncSessionActivityPlan',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['occurrenceId'],
          properties: { occurrenceId: uuidSchema },
        },
        response: {
          200: sessionActivityPlanSchema,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { occurrenceId } = request.params;
      return service.syncSessionActivityPlan(
        bearerCredential(request.headers.authorization),
        occurrenceId,
      );
    },
  );

  app.get(
    '/api/v1/facilitated-sessions',
    {
      schema: {
        operationId: 'listMyFacilitatedSessions',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        querystring: pageQuerySchema,
        response: {
          200: facilitatedSessionCollection,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
        },
      },
    },
    async (request) =>
      service.facilitatedSessions(
        bearerCredential(request.headers.authorization),
        request.query,
      ),
  );

  app.get(
    '/api/v1/class-runs/:runId/classroom',
    {
      schema: {
        operationId: 'getInstructionClassroomState',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['runId'],
          properties: { runId: uuidSchema },
        },
        response: {
          200: classroomStateSchema,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const { runId } = request.params;
      reply.header('Cache-Control', 'private, no-store');
      return service.classroomState(
        bearerCredential(request.headers.authorization),
        runId,
      );
    },
  );

  app.post(
    '/api/v1/class-runs/:runId/presentation/read',
    {
      schema: {
        operationId: 'readClassroomPresentation',
        tags: ['Instruction'],
        security: [],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['runId'],
          properties: { runId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['pairingToken'],
          properties: {
            pairingToken: { type: 'string', minLength: 16, maxLength: 1024 },
          },
        },
        response: {
          200: classroomStateSchema,
          400: errorSchema,
          404: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const { runId } = request.params;
      reply.header('Cache-Control', 'no-store');
      const body = request.body;
      return service.classroomPresentationState(runId, body.pairingToken);
    },
  );

  app.get(
    '/api/v1/class-sessions/:occurrenceId/online-run',
    {
      schema: {
        operationId: 'getJoinableOnlineRun',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        description:
          'The running online or blended session the calling learner can join now, with their open connection when they have already joined. run is null for anyone who cannot join.',
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['occurrenceId'],
          properties: { occurrenceId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['run'],
            properties: {
              run: {
                type: 'object',
                nullable: true,
                additionalProperties: false,
                required: ['runId', 'deliveryMode', 'connectionId'],
                properties: {
                  runId: uuidSchema,
                  deliveryMode: {
                    type: 'string',
                    enum: ['online_live', 'blended'],
                  },
                  connectionId: { ...uuidSchema, nullable: true },
                },
              },
            },
          },
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.joinableOnlineRun(
        bearerCredential(request.headers.authorization),
        request.params.occurrenceId,
      );
    },
  );

  app.post(
    '/api/v1/class-runs/:runId/online-connections',
    {
      schema: {
        operationId: 'joinOnlineInstructionSession',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        description:
          'An enrolled learner joins a running online or blended session from a client. The participant is the caller.',
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['runId'],
          properties: { runId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['connectionId', 'clientId'],
          properties: { connectionId: uuidSchema, clientId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['connectionId', 'runId', 'participantId', 'state'],
            properties: {
              connectionId: uuidSchema,
              runId: uuidSchema,
              participantId: uuidSchema,
              state: { type: 'string', enum: ['connected'] },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
        },
      },
    },
    async (request) =>
      service.joinOnlineSession(
        bearerCredential(request.headers.authorization),
        request.params.runId,
        request.body,
      ),
  );

  app.post(
    '/api/v1/class-runs/:runId/personal-device-connections',
    {
      schema: {
        operationId: 'pairInstructionPersonalDevice',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['runId'],
          properties: { runId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'participantId',
            'connectionId',
            'clientId',
            'siteId',
            'category',
            'pairingToken',
          ],
          properties: {
            participantId: uuidSchema,
            connectionId: uuidSchema,
            clientId: uuidSchema,
            siteId: uuidSchema,
            category: { type: 'string', minLength: 1, maxLength: 32 },
            pairingToken: { type: 'string', minLength: 16, maxLength: 1024 },
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['connectionId', 'runId', 'participantId', 'state'],
            properties: {
              connectionId: uuidSchema,
              runId: uuidSchema,
              participantId: uuidSchema,
              state: { type: 'string', enum: ['connected'] },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { runId } = request.params;
      return service.pairPersonalDevice(
        bearerCredential(request.headers.authorization),
        runId,
        request.body,
      );
    },
  );

  app.put(
    '/api/v1/activity-releases/:releaseId/results',
    {
      schema: {
        operationId: 'showInstructionActivityResults',
        summary:
          'Show or hide the counts of a question to the class and the room screen',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['releaseId'],
          properties: { releaseId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['shown'],
          properties: { shown: { type: 'boolean' } },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['releaseId', 'shown'],
            properties: { releaseId: uuidSchema, shown: { type: 'boolean' } },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { releaseId } = request.params;
      return service.showResults(
        bearerCredential(request.headers.authorization),
        releaseId,
        request.body.shown,
      );
    },
  );

  app.put(
    '/api/v1/session-device-connections/:connectionId/hand',
    {
      schema: {
        operationId: 'raiseInstructionHand',
        summary:
          'Raise or lower a hand in a running class; whoever teaches it may lower one',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['connectionId'],
          properties: { connectionId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['raised'],
          properties: { raised: { type: 'boolean' } },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['connectionId', 'raised'],
            properties: {
              connectionId: uuidSchema,
              raised: { type: 'boolean' },
            },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { connectionId } = request.params;
      return service.raiseHand(
        bearerCredential(request.headers.authorization),
        connectionId,
        request.body.raised,
      );
    },
  );

  app.post(
    '/api/v1/activity-releases/:releaseId/close',
    {
      schema: {
        operationId: 'closeInstructionActivity',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['releaseId'],
          properties: { releaseId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['eventId', 'requestId'],
          properties: { eventId: uuidSchema, requestId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['releaseId'],
            properties: { releaseId: uuidSchema },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { releaseId } = request.params;
      return service.closeActivity(
        bearerCredential(request.headers.authorization),
        releaseId,
        request.body,
      );
    },
  );

  app.post(
    '/api/v1/class-runs/:runId/media-control',
    {
      schema: {
        operationId: 'controlInstructionClassroomMedia',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['runId'],
          properties: { runId: uuidSchema },
        },
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'assetId',
            'command',
            'positionSeconds',
            'eventId',
            'requestId',
          ],
          properties: {
            assetId: uuidSchema,
            command: { type: 'string', enum: ['play', 'pause', 'seek'] },
            positionSeconds: { type: 'number', minimum: 0, maximum: 86400 },
            eventId: uuidSchema,
            requestId: uuidSchema,
          },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['eventId'],
            properties: { eventId: uuidSchema },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { runId } = request.params;
      return service.controlClassroomMedia(
        bearerCredential(request.headers.authorization),
        runId,
        request.body,
      );
    },
  );

  app.post(
    '/api/v1/session-device-connections/:connectionId/heartbeat',
    {
      schema: {
        operationId: 'heartbeatInstructionDevice',
        tags: ['Instruction'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['connectionId'],
          properties: { connectionId: uuidSchema },
        },
        response: {
          200: {
            type: 'object',
            additionalProperties: false,
            required: ['connectionId'],
            properties: { connectionId: uuidSchema },
          },
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
          409: errorSchema,
          422: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request) => {
      const { connectionId } = request.params;
      return service.heartbeatDevice(
        bearerCredential(request.headers.authorization),
        connectionId,
      );
    },
  );
}
