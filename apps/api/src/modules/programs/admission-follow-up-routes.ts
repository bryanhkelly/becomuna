import type { FastifyInstance } from 'fastify';
import {
  withCommandAttributionBoundary,
  withSessionSql,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { requireVisibleResult } from '../../foundation/errors.js';
import {
  collectionSchemaOf,
  errorSchema,
  idempotencyKeySchema,
  instant,
  pageInput,
  pageOf,
  pageQuerySchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import {
  bearerCredential,
  deterministicId,
} from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

/**
 * What happens between a decision and the first class: offers and enrollments
 * put off to a later date, people waiting for a seat, and how far applicants
 * come.
 */

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
} as const;
const security = [{ bearerAuth: [] }];
const tags = ['Programs'];
const text = { type: 'string' } as const;
const flag = { type: 'boolean' } as const;
const count = { type: 'integer', minimum: 0 } as const;
const day = { type: 'string', format: 'date' } as const;
const timestamp = { type: 'string', format: 'date-time' } as const;
const optionalId = { ...uuidSchema, nullable: true } as const;
const operationParams = recordSchemaOf({ operationId: uuidSchema });

/** Why someone has not reached the next step, in the order of the steps. */
const progressReasons = [
  'not_sent',
  'withdrew',
  'not_admitted',
  'admission_waitlist',
  'decision_postponed',
  'question_open',
  'decision_waiting',
  'deferred',
  'offer_declined',
  'offer_withdrawn',
  'offer_expired',
  'condition_open',
  'offer_waiting',
  'seat_waiting',
  'no_class',
  'left_before_start',
  'not_attended',
  'class_not_met',
] as const;
type ProgressReason = (typeof progressReasons)[number];
const reasonSchema = { type: 'string', enum: progressReasons } as const;
const step = { type: 'integer', minimum: 1, maximum: 6 } as const;
const range = { deploymentId: uuidSchema, from: day, to: day } as const;

interface DeferralRow {
  deferral_id: string;
  offer_id: string | null;
  enrollment_id: string | null;
  person_id: string;
  deployment_id: string;
  deployment_name: string;
  return_on: string;
}

export function registerAdmissionFollowUpRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const read = <Row extends object>(
    authorization: string | undefined,
    query: string,
    values: unknown[],
  ) =>
    withSessionSql(
      database,
      bearerCredential(authorization),
      true,
      async (sql) => (await sql.query<Row>(query, values)).rows,
    );
  const command = <Row extends object>(
    authorization: string | undefined,
    query: string,
    values: unknown[],
  ) =>
    withCommandAttributionBoundary(
      database,
      bearerCredential(authorization),
      false,
      async (sql, principal) =>
        requireVisibleResult(
          (
            await sql.query<Row>(query, [
              principal.sessionId,
              principal.digest,
              ...values,
            ])
          ).rows,
        ),
    );
  const deferral = (row: DeferralRow) => ({
    deferralId: row.deferral_id,
    offerId: row.offer_id,
    enrollmentId: row.enrollment_id,
    personId: row.person_id,
    deploymentId: row.deployment_id,
    deploymentName: row.deployment_name,
    returnOn: row.return_on,
  });
  const deferralSchema = {
    deferralId: uuidSchema,
    offerId: optionalId,
    enrollmentId: optionalId,
    personId: uuidSchema,
    deploymentId: uuidSchema,
    deploymentName: text,
    returnOn: day,
  } as const;

  app.post(
    '/api/v1/enrollment-deferrals',
    {
      schema: {
        operationId: 'deferEnrollment',
        description:
          'Enrollment staff put an admission offer or an enrollment off to a later date. Name one of the two. An unanswered offer stays open until the end of that date. A deferred enrollment gives up its class places and places in line now. Sending another date replaces the open deferral.',
        tags,
        security,
        body: recordSchemaOf(
          {
            offerId: uuidSchema,
            enrollmentId: uuidSchema,
            returnOn: day,
            reason: { type: 'string', minLength: 1, maxLength: 2000 },
            idempotencyKey: idempotencyKeySchema,
          },
          ['offerId', 'enrollmentId'],
        ),
        response: {
          200: recordSchemaOf({
            deferralId: uuidSchema,
            returnOn: day,
            classesEnded: count,
            offerExpiresAt: { ...timestamp, nullable: true },
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const { offerId, enrollmentId, returnOn, reason, idempotencyKey } =
        request.body;
      const row = await command<{
        deferral_id: string;
        return_on: string;
        classes_ended: number;
        offer_expires_at: Date | null;
      }>(
        request.headers.authorization,
        `SELECT deferral_id, return_on::text, classes_ended, offer_expires_at
           FROM becomuna_auth.defer_enrollment($1,$2,$3,$4,$5,$6,$7)`,
        [
          deterministicId([
            'enrollment-deferral',
            (offerId ?? '').toLowerCase(),
            (enrollmentId ?? '').toLowerCase(),
            idempotencyKey,
          ]),
          offerId ?? null,
          enrollmentId ?? null,
          returnOn,
          reason,
        ],
      );
      return {
        deferralId: row.deferral_id,
        returnOn: row.return_on,
        classesEnded: row.classes_ended,
        offerExpiresAt: instant(row.offer_expires_at),
      };
    },
  );

  app.post(
    '/api/v1/enrollment-deferrals/:deferralId/end',
    {
      schema: {
        operationId: 'endEnrollmentDeferral',
        description:
          'Enrollment staff end a deferral early. A deferred enrollment is active again; class places are chosen anew.',
        tags,
        security,
        params: recordSchemaOf({ deferralId: uuidSchema }),
        response: {
          200: recordSchemaOf({ deferralId: uuidSchema, endedAt: timestamp }),
          ...errors,
        },
      },
    },
    async (request) => {
      const row = await command<{ deferral_id: string; ended_at: Date }>(
        request.headers.authorization,
        'SELECT * FROM becomuna_auth.end_enrollment_deferral($1,$2,$3)',
        [request.params.deferralId],
      );
      return {
        deferralId: row.deferral_id,
        endedAt: instant(row.ended_at),
      };
    },
  );

  app.get(
    '/api/v1/operations/:operationId/enrollment-deferrals',
    {
      schema: {
        operationId: 'listEnrollmentDeferrals',
        description:
          'Offers and enrollments put off to a later date, the earliest first, for enrollment staff.',
        tags,
        security,
        params: operationParams,
        querystring: {
          ...pageQuerySchema,
          properties: {
            ...pageQuerySchema.properties,
            offerId: uuidSchema,
            enrollmentId: uuidSchema,
          },
        },
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              ...deferralSchema,
              applicationId: optionalId,
              personName: text,
              due: {
                ...flag,
                description:
                  'The return date is today or earlier, in the time zone of the school.',
              },
              reason: text,
              recordedAt: timestamp,
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) => {
      const { limit, fetchLimit, after } = pageInput(request.query);
      const rows = await read<
        DeferralRow & {
          application_id: string | null;
          person_name: string;
          due: boolean;
          reason: string;
          recorded_at: Date;
        }
      >(
        request.headers.authorization,
        `SELECT deferral_id, offer_id, enrollment_id, application_id, person_id, person_name,
                deployment_id, deployment_name, return_on::text, due, reason, recorded_at
           FROM becomuna_auth.list_enrollment_deferrals($1,$2,$3,$4,$5)`,
        [
          request.params.operationId,
          request.query.offerId ?? null,
          request.query.enrollmentId ?? null,
          fetchLimit,
          after,
        ],
      );
      return pageOf(
        rows.map((row) => ({
          ...deferral(row),
          applicationId: row.application_id,
          personName: row.person_name,
          due: row.due,
          reason: row.reason,
          recordedAt: instant(row.recorded_at),
        })),
        limit,
        (item) => item.deferralId,
      );
    },
  );

  app.get(
    '/api/v1/me/enrollment-deferrals',
    {
      schema: {
        operationId: 'listMyEnrollmentDeferrals',
        description:
          'Open deferrals of the signed-in person and of the children whose enrollment they handle. The reason staff wrote is not included.',
        tags,
        security,
        querystring: pageQuerySchema,
        response: {
          200: collectionSchemaOf(recordSchemaOf(deferralSchema)),
          ...errors,
        },
      },
    },
    async (request) => {
      const { limit, fetchLimit, after } = pageInput(request.query);
      const rows = await read<DeferralRow>(
        request.headers.authorization,
        `SELECT deferral_id, offer_id, enrollment_id, person_id, deployment_id,
                deployment_name, return_on::text
           FROM becomuna_auth.my_enrollment_deferrals($1,$2)`,
        [fetchLimit, after],
      );
      return pageOf(rows.map(deferral), limit, (item) => item.deferralId);
    },
  );

  app.get(
    '/api/v1/operations/:operationId/class-waitlists',
    {
      schema: {
        operationId: 'listClassWaitlists',
        description:
          'Everyone waiting for a class or holding a seat they have not taken yet, by class and in the order they joined, for enrollment staff.',
        tags,
        security,
        params: operationParams,
        querystring: {
          ...pageQuerySchema,
          properties: { ...pageQuerySchema.properties, classId: uuidSchema },
        },
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              waitlistId: uuidSchema,
              classId: uuidSchema,
              classTitle: text,
              deploymentId: uuidSchema,
              deploymentName: text,
              personId: uuidSchema,
              personName: text,
              place: { type: 'integer', minimum: 1 },
              state: { type: 'string', enum: ['waiting', 'offered'] },
              joinedAt: timestamp,
              seatHeldUntil: { ...timestamp, nullable: true },
              openSeats: {
                ...count,
                nullable: true,
                description:
                  'Seats nobody has or holds. Null when the class has no limit.',
              },
              registrationOpen: flag,
              waitsForEarlier: flag,
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) => {
      const { limit, fetchLimit, after } = pageInput(request.query);
      const rows = await read<{
        waitlist_id: string;
        class_id: string;
        class_title: string;
        deployment_id: string;
        deployment_name: string;
        person_id: string;
        person_name: string;
        place: number;
        state: 'waiting' | 'offered';
        queued_at: Date;
        hold_expires_at: Date | null;
        open_seats: number | null;
        waits_for_earlier: boolean;
        registration_open: boolean;
      }>(
        request.headers.authorization,
        'SELECT * FROM becomuna_auth.list_class_waitlists($1,$2,$3,$4)',
        [
          request.params.operationId,
          request.query.classId ?? null,
          fetchLimit,
          after,
        ],
      );
      return pageOf(
        rows.map((row) => ({
          waitlistId: row.waitlist_id,
          classId: row.class_id,
          classTitle: row.class_title,
          deploymentId: row.deployment_id,
          deploymentName: row.deployment_name,
          personId: row.person_id,
          personName: row.person_name,
          place: row.place,
          state: row.state,
          joinedAt: instant(row.queued_at),
          seatHeldUntil: instant(row.hold_expires_at),
          openSeats: row.open_seats,
          registrationOpen: row.registration_open,
          waitsForEarlier: row.waits_for_earlier,
        })),
        limit,
        (item) => item.waitlistId,
      );
    },
  );

  app.post(
    '/api/v1/classes/:classId/seat-offers',
    {
      schema: {
        operationId: 'offerWaitlistSeat',
        description:
          'Enrollment staff hold the next free seat for the person who has waited longest, and tell them. Refused while the class is full, registration is closed or nobody waits.',
        tags,
        security,
        params: recordSchemaOf({ classId: uuidSchema }),
        body: recordSchemaOf({
          days: { type: 'integer', minimum: 1, maximum: 14 },
          idempotencyKey: idempotencyKeySchema,
        }),
        response: {
          200: recordSchemaOf({
            reservationId: uuidSchema,
            personId: uuidSchema,
            personName: text,
            heldUntil: timestamp,
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const { classId } = request.params;
      const row = await command<{
        reservation_id: string;
        person_id: string;
        person_name: string;
        expires_at: Date;
      }>(
        request.headers.authorization,
        'SELECT * FROM becomuna_auth.offer_waitlist_seat($1,$2,$3,$4,$5)',
        [
          classId,
          deterministicId([
            'waitlist-seat-offer',
            classId.toLowerCase(),
            request.body.idempotencyKey,
          ]),
          request.body.days,
        ],
      );
      return {
        reservationId: row.reservation_id,
        personId: row.person_id,
        personName: row.person_name,
        heldUntil: instant(row.expires_at),
      };
    },
  );

  app.get(
    '/api/v1/operations/:operationId/application-progress',
    {
      schema: {
        operationId: 'getApplicationProgress',
        description:
          'How many people reached each step from application to first class, for enrollment staff. It counts applications started from one day to another, in the time zone of the school; without days, the year up to today. A person counts once, at the furthest step any of those applications reached. Steps: 1 started, 2 sent, 3 admitted, 4 offer accepted, 5 has a class, 6 took part once.',
        tags,
        security,
        params: operationParams,
        querystring: recordSchemaOf(range, ['deploymentId', 'from', 'to']),
        response: {
          200: recordSchemaOf({
            from: day,
            to: day,
            reached: {
              type: 'array',
              minItems: 6,
              maxItems: 6,
              items: count,
              description: 'People who reached each step, in order.',
            },
            stopped: {
              type: 'array',
              description: 'Where the others are now, and why.',
              items: recordSchemaOf({
                step,
                reason: reasonSchema,
                people: count,
              }),
            },
            enrolledWithoutApplication: {
              ...count,
              description:
                'People who joined a class on these days without an application. They are in no step.',
            },
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const { deploymentId, from, to } = request.query;
      const row = requireVisibleResult(
        await read<{
          from_day: string;
          to_day: string;
          steps: number[];
          stopped: { step: number; reason: ProgressReason; people: number }[];
          without_application: number;
        }>(
          request.headers.authorization,
          `SELECT from_day::text, to_day::text, steps, stopped, without_application
             FROM becomuna_auth.application_progress_summary($1,$2,$3,$4)`,
          [
            request.params.operationId,
            deploymentId ?? null,
            from ?? null,
            to ?? null,
          ],
        ),
      );
      return {
        from: row.from_day,
        to: row.to_day,
        reached: row.steps,
        stopped: row.stopped,
        enrolledWithoutApplication: row.without_application,
      };
    },
  );

  app.get(
    '/api/v1/operations/:operationId/application-progress/people',
    {
      schema: {
        operationId: 'listApplicationProgressPeople',
        description:
          'The people behind one number of the application progress, by name. Leave the reason out for those who reached the last step.',
        tags,
        security,
        params: operationParams,
        querystring: {
          ...pageQuerySchema,
          required: ['from', 'to', 'step'],
          properties: {
            ...pageQuerySchema.properties,
            ...range,
            step,
            reason: reasonSchema,
          },
        },
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              personId: uuidSchema,
              personName: text,
              applicationId: uuidSchema,
              deploymentId: uuidSchema,
              deploymentName: text,
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) => {
      const { query } = request;
      const { limit, fetchLimit, after } = pageInput(query);
      const rows = await read<{
        person_id: string;
        person_name: string;
        application_id: string;
        deployment_id: string;
        deployment_name: string;
      }>(
        request.headers.authorization,
        'SELECT * FROM becomuna_auth.application_progress_people($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          request.params.operationId,
          query.deploymentId ?? null,
          query.from,
          query.to,
          query.step,
          query.reason ?? null,
          fetchLimit,
          after,
        ],
      );
      return pageOf(
        rows.map((row) => ({
          personId: row.person_id,
          personName: row.person_name,
          applicationId: row.application_id,
          deploymentId: row.deployment_id,
          deploymentName: row.deployment_name,
        })),
        limit,
        (item) => item.personId,
      );
    },
  );

  const optionalTime = { ...timestamp, nullable: true } as const;
  app.put(
    '/api/v1/deployments/:deploymentId/application-dates',
    {
      schema: {
        operationId: 'setApplicationDates',
        tags,
        security,
        summary: 'Set when a running program takes applications',
        description:
          'For enrollment staff. Null means no limit. Outside the dates a new or unsent application is refused; one already sent goes on. Checked against the revision the program shows.',
        params: recordSchemaOf({ deploymentId: uuidSchema }),
        body: recordSchemaOf({
          opensAt: optionalTime,
          closesAt: optionalTime,
          expectedRevision: { type: 'integer', minimum: 0 },
        }),
        response: {
          200: recordSchemaOf({
            opensAt: optionalTime,
            closesAt: optionalTime,
            revision: { type: 'integer', minimum: 1 },
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const { opensAt, closesAt, expectedRevision } = request.body;
      const saved = await command<{ revision: number }>(
        request.headers.authorization,
        'SELECT becomuna_auth.set_application_window($1,$2,$3,$4,$5,$6) AS revision',
        [
          request.params.deploymentId.toLowerCase(),
          expectedRevision,
          opensAt,
          closesAt,
        ],
      );
      return {
        opensAt: instant(opensAt),
        closesAt: instant(closesAt),
        revision: saved.revision,
      };
    },
  );
}
