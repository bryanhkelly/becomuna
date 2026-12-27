import type { FastifyInstance } from 'fastify';
import type { Database } from '../../foundation/database.js';
import { bearerCredential } from '../../foundation/identity.js';
import {
  errorSchema,
  idempotencyKeySchema as idempotency,
  pageQuerySchema,
  uuidSchema,
} from '../../foundation/http.js';
import { sisProjections } from './contracts.js';
import { createSisService } from './service.js';
import { registerSafeguardingIntakeRoutes } from './safeguarding-intake-routes.js';
import { registerSafetyAlertRoutes } from './safety-alert-routes.js';
import { registerAttendanceRecordingRoutes } from './attendance-recording-routes.js';
import { registerStudentSupportLifecycleRoutes } from './student-support-lifecycle-routes.js';
import { registerSchoolCalendarRoutes } from './school-calendar-routes.js';
import { registerSchoolOperationsRoutes } from './school-operations-routes.js';

const decimal = {
  type: 'string',
  pattern: '^[0-9]+(?:\\.[0-9]{1,6})?$',
} as const;

const commandErrors = {
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
} as const;

export function registerSisRoutes(
  app: FastifyInstance,
  database: Database,
): void {
  registerSafeguardingIntakeRoutes(app, database);
  registerSafetyAlertRoutes(app, database);
  registerAttendanceRecordingRoutes(app, database);
  registerStudentSupportLifecycleRoutes(app, database);
  registerSchoolCalendarRoutes(app, database);
  registerSchoolOperationsRoutes(app, database);
  const service = createSisService(database);
  app.post(
    '/api/v1/academic-years',
    {
      schema: {
        operationId: 'createAcademicYear',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'operationId',
            'name',
            'startsOn',
            'endsOn',
            'idempotencyKey',
          ],
          properties: {
            operationId: uuidSchema,
            name: { type: 'string', minLength: 1, maxLength: 200 },
            startsOn: { type: 'string', format: 'date' },
            endsOn: { type: 'string', format: 'date' },
            idempotencyKey: idempotency,
          },
        },
        response: { 200: sisProjections.createAcademicYear, ...commandErrors },
      },
    },
    async (request, reply) =>
      reply.status(200).send(
        await service.createYear(
          bearerCredential(request.headers.authorization),
          request.body as {
            operationId: string;
            name: string;
            startsOn: string;
            endsOn: string;
            idempotencyKey: string;
          },
        ),
      ),
  );

  app.post(
    '/api/v1/academic-terms',
    {
      schema: {
        operationId: 'createAcademicTerm',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'academicYearId',
            'name',
            'startsOn',
            'endsOn',
            'idempotencyKey',
          ],
          properties: {
            academicYearId: uuidSchema,
            name: { type: 'string', minLength: 1, maxLength: 200 },
            startsOn: { type: 'string', format: 'date' },
            endsOn: { type: 'string', format: 'date' },
            idempotencyKey: idempotency,
          },
        },
        response: { 200: sisProjections.createAcademicTerm, ...commandErrors },
      },
    },
    async (request) =>
      service.createTerm(
        bearerCredential(request.headers.authorization),
        request.body as {
          academicYearId: string;
          name: string;
          startsOn: string;
          endsOn: string;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/academic-students',
    {
      schema: {
        operationId: 'createAcademicStudent',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'operationId',
            'personId',
            'studentNumber',
            'idempotencyKey',
          ],
          properties: {
            operationId: uuidSchema,
            personId: uuidSchema,
            studentNumber: { type: 'string', minLength: 1, maxLength: 100 },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: sisProjections.createAcademicStudent,
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.createStudent(
        bearerCredential(request.headers.authorization),
        request.body as {
          operationId: string;
          personId: string;
          studentNumber: string;
          idempotencyKey: string;
        },
      ),
  );

  app.get(
    '/api/v1/academic-students',
    {
      schema: {
        operationId: 'listAcademicStudents',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId'],
          properties: {
            operationId: uuidSchema,
            limit: { type: 'integer', minimum: 1, maximum: 99 },
            cursor: { type: 'string', minLength: 1, maxLength: 200 },
          },
        },
        response: {
          200: sisProjections.students,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const query = request.query as {
        operationId: string;
        limit?: number;
        cursor?: string;
      };
      return service.students(
        bearerCredential(request.headers.authorization),
        query.operationId,
        query,
      );
    },
  );

  app.post(
    '/api/v1/academic-placements',
    {
      schema: {
        operationId: 'placeAcademicStudent',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'studentRecordId',
            'enrollmentId',
            'academicYearId',
            'gradeLevel',
            'validFrom',
            'idempotencyKey',
          ],
          properties: {
            studentRecordId: uuidSchema,
            enrollmentId: uuidSchema,
            academicYearId: uuidSchema,
            gradeLevel: { type: 'string', minLength: 1, maxLength: 100 },
            validFrom: { type: 'string', format: 'date-time' },
            validTo: {
              type: 'string',
              format: 'date-time',
              nullable: true,
            },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: sisProjections.placeAcademicStudent,
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.placeStudent(
        bearerCredential(request.headers.authorization),
        request.body as {
          studentRecordId: string;
          enrollmentId: string;
          academicYearId: string;
          gradeLevel: string;
          validFrom: string;
          validTo?: string | null;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/daily-attendance',
    {
      schema: {
        operationId: 'recordDailyAttendance',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'enrollmentId',
            'attendanceDate',
            'state',
            'presenceIds',
            'idempotencyKey',
          ],
          properties: {
            enrollmentId: uuidSchema,
            attendanceDate: { type: 'string', format: 'date' },
            state: {
              type: 'string',
              enum: ['present', 'absent', 'late', 'excused', 'partial'],
            },
            priorAttendanceId: { ...uuidSchema, nullable: true },
            presenceIds: {
              type: 'array',
              maxItems: 99,
              uniqueItems: true,
              items: uuidSchema,
            },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: sisProjections.recordDailyAttendance,
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.recordAttendance(
        bearerCredential(request.headers.authorization),
        request.body as {
          enrollmentId: string;
          attendanceDate: string;
          state: string;
          priorAttendanceId?: string | null;
          presenceIds: string[];
          idempotencyKey: string;
        },
      ),
  );

  app.get(
    '/api/v1/daily-attendance',
    {
      schema: {
        operationId: 'listDailyAttendance',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: {
          ...pageQuerySchema,
          required: ['operationId'],
          properties: {
            ...pageQuerySchema.properties,
            operationId: uuidSchema,
          },
        },
        response: {
          200: sisProjections.attendance,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const query = request.query as {
        operationId: string;
        limit?: number;
        cursor?: string;
      };
      return service.attendance(
        bearerCredential(request.headers.authorization),
        query.operationId,
        query,
      );
    },
  );

  app.post(
    '/api/v1/official-academic-grades',
    {
      schema: {
        operationId: 'adoptOfficialAcademicGrade',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['studentRecordId', 'outcomeId', 'idempotencyKey'],
          properties: {
            studentRecordId: uuidSchema,
            outcomeId: uuidSchema,
            termId: { ...uuidSchema, nullable: true },
            priorGradeId: { ...uuidSchema, nullable: true },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: sisProjections.adoptOfficialAcademicGrade,
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.adoptGrade(
        bearerCredential(request.headers.authorization),
        request.body as {
          studentRecordId: string;
          outcomeId: string;
          termId?: string | null;
          priorGradeId?: string | null;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/academic-credit-awards',
    {
      schema: {
        operationId: 'awardAcademicCredit',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['officialGradeId', 'credits', 'subject', 'idempotencyKey'],
          properties: {
            officialGradeId: uuidSchema,
            credits: decimal,
            subject: { type: 'string', minLength: 1, maxLength: 200 },
            idempotencyKey: idempotency,
          },
        },
        response: { 200: sisProjections.awardAcademicCredit, ...commandErrors },
      },
    },
    async (request) =>
      service.awardCredit(
        bearerCredential(request.headers.authorization),
        request.body as {
          officialGradeId: string;
          credits: string;
          subject: string;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/academic-transcripts',
    {
      schema: {
        operationId: 'issueAcademicTranscript',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['studentRecordId', 'operationId', 'idempotencyKey'],
          properties: {
            studentRecordId: uuidSchema,
            operationId: uuidSchema,
            priorIssuanceId: { ...uuidSchema, nullable: true },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: sisProjections.issueAcademicTranscript,
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.issueTranscript(
        bearerCredential(request.headers.authorization),
        request.body as {
          studentRecordId: string;
          operationId: string;
          priorIssuanceId?: string | null;
          idempotencyKey: string;
        },
      ),
  );

  const reportCardOperationQuery = {
    ...pageQuerySchema,
    required: ['operationId'],
    properties: { ...pageQuerySchema.properties, operationId: uuidSchema },
  } as const;
  const reportCardClassParams = {
    type: 'object',
    additionalProperties: false,
    required: ['classId'],
    properties: { classId: uuidSchema },
  } as const;
  app.get(
    '/api/v1/classes/:classId/period-grading-policies',
    {
      schema: {
        operationId: 'listClassPeriodGradingPolicies',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: reportCardClassParams,
        querystring: reportCardOperationQuery,
        response: { 200: sisProjections.classPeriodPolicies, ...commandErrors },
      },
    },
    async (request) =>
      service.classPeriodPolicies(
        bearerCredential(request.headers.authorization),
        (request.params as { classId: string }).classId,
        request.query as {
          operationId: string;
          limit?: number;
          cursor?: string;
        },
      ),
  );
  app.post(
    '/api/v1/classes/:classId/period-grading-policies',
    {
      schema: {
        operationId: 'configureClassPeriodGradingPolicy',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: reportCardClassParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'operationId',
            'name',
            'bands',
            'validFrom',
            'validTo',
            'idempotencyKey',
          ],
          properties: {
            operationId: uuidSchema,
            name: { type: 'string', minLength: 1, maxLength: 200 },
            validFrom: { type: 'string', format: 'date-time' },
            validTo: { type: 'string', format: 'date-time' },
            idempotencyKey: idempotency,
            bands: {
              type: 'array',
              minItems: 1,
              maxItems: 30,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['label', 'minPercent'],
                properties: {
                  label: { type: 'string', minLength: 1, maxLength: 20 },
                  minPercent: { type: 'number', minimum: 0, maximum: 100 },
                },
              },
            },
          },
        },
        response: {
          200: sisProjections.configureClassPeriodPolicy,
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.configureClassPeriodPolicy(
        bearerCredential(request.headers.authorization),
        (request.params as { classId: string }).classId,
        request.body as Parameters<
          typeof service.configureClassPeriodPolicy
        >[2],
      ),
  );
  app.get(
    '/api/v1/grading-periods',
    {
      schema: {
        operationId: 'listGradingPeriods',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: reportCardOperationQuery,
        response: { 200: sisProjections.reportCardPeriods, ...commandErrors },
      },
    },
    async (request) =>
      service.listReportCardPeriods(
        bearerCredential(request.headers.authorization),
        request.query as {
          operationId: string;
          limit?: number;
          cursor?: string;
        },
      ),
  );
  app.post(
    '/api/v1/grading-periods',
    {
      schema: {
        operationId: 'createGradingPeriod',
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
            code: { type: 'string', pattern: '^[a-zA-Z0-9_-]{1,40}$' },
            title: { type: 'string', minLength: 1, maxLength: 200 },
            startsOn: { type: 'string', format: 'date' },
            endsOn: { type: 'string', format: 'date' },
            postingOpensAt: {
              type: 'string',
              format: 'date-time',
              nullable: true,
            },
            postingClosesAt: {
              type: 'string',
              format: 'date-time',
              nullable: true,
            },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: sisProjections.createReportCardPeriod,
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.createReportCardPeriod(
        bearerCredential(request.headers.authorization),
        request.body as Parameters<typeof service.createReportCardPeriod>[1],
      ),
  );
  app.get(
    '/api/v1/classes/:classId/grade-checkpoints',
    {
      schema: {
        operationId: 'listClassGradeCheckpoints',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: reportCardClassParams,
        querystring: reportCardOperationQuery,
        response: {
          200: sisProjections.reportCardCheckpoints,
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.listReportCardCheckpoints(
        bearerCredential(request.headers.authorization),
        (request.params as { classId: string }).classId,
        request.query as {
          operationId: string;
          limit?: number;
          cursor?: string;
        },
      ),
  );
  app.post(
    '/api/v1/classes/:classId/grade-checkpoints',
    {
      schema: {
        operationId: 'createClassGradeCheckpoint',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: reportCardClassParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'operationId',
            'periodId',
            'code',
            'title',
            'kind',
            'timezone',
            'idempotencyKey',
          ],
          properties: {
            operationId: uuidSchema,
            periodId: uuidSchema,
            code: { type: 'string', pattern: '^[a-zA-Z0-9_-]{1,40}$' },
            title: { type: 'string', minLength: 1, maxLength: 200 },
            kind: { type: 'string', enum: ['interim', 'final'] },
            timezone: { type: 'string', minLength: 1, maxLength: 100 },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: sisProjections.createReportCardCheckpoint,
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.createReportCardCheckpoint(
        bearerCredential(request.headers.authorization),
        (request.params as { classId: string }).classId,
        request.body as Parameters<
          typeof service.createReportCardCheckpoint
        >[2],
      ),
  );

  const reportCardPeriodParams = {
    type: 'object',
    additionalProperties: false,
    required: ['classId', 'checkpointId'],
    properties: { classId: uuidSchema, checkpointId: uuidSchema },
  } as const;

  app.get(
    '/api/v1/classes/:classId/report-cards/:checkpointId/preview',
    {
      schema: {
        operationId: 'previewReportCardPeriod',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: reportCardPeriodParams,
        querystring: {
          ...pageQuerySchema,
          required: ['operationId'],
          properties: {
            ...pageQuerySchema.properties,
            operationId: uuidSchema,
          },
        },
        response: {
          200: sisProjections.reportCardPeriodPreview,
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.reportCardPeriodPreview(
        bearerCredential(request.headers.authorization),
        request.params as { classId: string; checkpointId: string },
        request.query as {
          operationId: string;
          limit?: number;
          cursor?: string;
        },
      ),
  );

  app.post(
    '/api/v1/classes/:classId/report-cards/:checkpointId/publication',
    {
      schema: {
        operationId: 'publishReportCardPeriod',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        params: reportCardPeriodParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId', 'rows', 'idempotencyKey'],
          properties: {
            operationId: uuidSchema,
            idempotencyKey: idempotency,
            rows: {
              type: 'array',
              minItems: 1,
              maxItems: 100,
              items: {
                type: 'object',
                additionalProperties: false,
                required: [
                  'enrollmentId',
                  'studentRecordId',
                  'outcomeId',
                  'priorGradeId',
                ],
                properties: {
                  enrollmentId: uuidSchema,
                  studentRecordId: uuidSchema,
                  outcomeId: uuidSchema,
                  priorGradeId: { ...uuidSchema, nullable: true },
                },
              },
            },
          },
        },
        response: {
          200: sisProjections.reportCardPeriodPublication,
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.publishReportCardPeriod(
        bearerCredential(request.headers.authorization),
        request.params as { classId: string; checkpointId: string },
        request.body as Parameters<typeof service.publishReportCardPeriod>[2],
      ),
  );

  app.get(
    '/api/v1/report-card-grades',
    {
      schema: {
        operationId: 'listReportCardGrades',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: {
          ...pageQuerySchema,
          required: ['operationId'],
          properties: {
            ...pageQuerySchema.properties,
            operationId: uuidSchema,
          },
        },
        response: {
          200: sisProjections.reportCardGrades,
          400: errorSchema,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const query = request.query as {
        operationId: string;
        limit?: number;
        cursor?: string;
      };
      return service.reportCardGrades(
        bearerCredential(request.headers.authorization),
        query.operationId,
        query,
      );
    },
  );

  app.get(
    '/api/v1/academic-transcripts',
    {
      schema: {
        operationId: 'listAcademicTranscripts',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: {
          ...pageQuerySchema,
          required: ['operationId'],
          properties: {
            ...pageQuerySchema.properties,
            operationId: uuidSchema,
          },
        },
        response: {
          200: sisProjections.transcripts,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const query = request.query as {
        operationId: string;
        limit?: number;
        cursor?: string;
      };
      return service.transcripts(
        bearerCredential(request.headers.authorization),
        query.operationId,
        query,
      );
    },
  );

  app.get(
    '/api/v1/graduation-eligibility',
    {
      schema: {
        operationId: 'getGraduationEligibility',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['studentRecordId', 'requirementId'],
          properties: {
            studentRecordId: uuidSchema,
            requirementId: uuidSchema,
          },
        },
        response: {
          200: sisProjections.eligibility,
          401: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request) => {
      const query = request.query as {
        studentRecordId: string;
        requirementId: string;
      };
      return service.eligibility(
        bearerCredential(request.headers.authorization),
        query.studentRecordId,
        query.requirementId,
      );
    },
  );

  app.post(
    '/api/v1/graduation-decisions',
    {
      schema: {
        operationId: 'recordGraduationDecision',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'studentRecordId',
            'requirementId',
            'decision',
            'idempotencyKey',
          ],
          properties: {
            studentRecordId: uuidSchema,
            requirementId: uuidSchema,
            decision: {
              type: 'string',
              enum: ['approved', 'denied', 'deferred'],
            },
            priorDecisionId: { ...uuidSchema, nullable: true },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: sisProjections.recordGraduationDecision,
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.decideGraduation(
        bearerCredential(request.headers.authorization),
        request.body as {
          studentRecordId: string;
          requirementId: string;
          decision: 'approved' | 'denied' | 'deferred';
          priorDecisionId?: string | null;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/student-custody-holds',
    {
      schema: {
        operationId: 'recordStudentCustodyHold',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'operationId',
            'personId',
            'reason',
            'validFrom',
            'idempotencyKey',
          ],
          properties: {
            operationId: uuidSchema,
            personId: uuidSchema,
            reason: { type: 'string', minLength: 1, maxLength: 4000 },
            validFrom: { type: 'string', format: 'date-time' },
            validTo: {
              type: 'string',
              format: 'date-time',
              nullable: true,
            },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: sisProjections.recordStudentCustodyHold,
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.recordCustody(
        bearerCredential(request.headers.authorization),
        request.body as {
          operationId: string;
          personId: string;
          reason: string;
          validFrom: string;
          validTo?: string | null;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/student-health-visits',
    {
      schema: {
        operationId: 'recordStudentHealthVisit',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: [
            'operationId',
            'personId',
            'occurredAt',
            'details',
            'idempotencyKey',
          ],
          properties: {
            operationId: uuidSchema,
            personId: uuidSchema,
            occurredAt: { type: 'string', format: 'date-time' },
            details: { type: 'object', additionalProperties: true },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: sisProjections.recordStudentHealthVisit,
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.recordHealthVisit(
        bearerCredential(request.headers.authorization),
        request.body as {
          operationId: string;
          personId: string;
          occurredAt: string;
          details: Record<string, unknown>;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/student-support-plans',
    {
      schema: {
        operationId: 'createStudentSupportPlan',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId', 'personId', 'goals', 'idempotencyKey'],
          properties: {
            operationId: uuidSchema,
            personId: uuidSchema,
            goals: { type: 'object', additionalProperties: true },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: sisProjections.createStudentSupportPlan,
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.createSupportPlan(
        bearerCredential(request.headers.authorization),
        request.body as {
          operationId: string;
          personId: string;
          goals: Record<string, unknown>;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/student-safeguarding-cases',
    {
      schema: {
        operationId: 'openStudentSafeguardingCase',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId', 'personId', 'details', 'idempotencyKey'],
          properties: {
            operationId: uuidSchema,
            personId: uuidSchema,
            details: { type: 'object', additionalProperties: true },
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: sisProjections.openStudentSafeguardingCase,
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.openSafeguardingCase(
        bearerCredential(request.headers.authorization),
        request.body as {
          operationId: string;
          personId: string;
          details: Record<string, unknown>;
          idempotencyKey: string;
        },
      ),
  );

  app.post(
    '/api/v1/pickup-decisions',
    {
      schema: {
        operationId: 'recordPickupDecision',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['presenceId', 'collectorId', 'idempotencyKey'],
          properties: {
            presenceId: uuidSchema,
            collectorId: uuidSchema,
            idempotencyKey: idempotency,
          },
        },
        response: {
          200: sisProjections.recordPickupDecision,
          ...commandErrors,
        },
      },
    },
    async (request) =>
      service.recordPickup(
        bearerCredential(request.headers.authorization),
        request.body as {
          presenceId: string;
          collectorId: string;
          idempotencyKey: string;
        },
      ),
  );

  app.get(
    '/api/v1/restricted-student-records',
    {
      schema: {
        operationId: 'listRestrictedStudentRecords',
        tags: ['SIS'],
        security: [{ bearerAuth: [] }],
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['operationId', 'personId'],
          properties: {
            operationId: uuidSchema,
            personId: uuidSchema,
          },
        },
        response: {
          200: sisProjections.listRestrictedStudentRecords,
          401: errorSchema,
          403: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const query = request.query as { operationId: string; personId: string };
      return service.restrictedRecords(
        bearerCredential(request.headers.authorization),
        query.operationId,
        query.personId,
      );
    },
  );
}
