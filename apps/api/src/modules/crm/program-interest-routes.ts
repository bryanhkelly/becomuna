import type { FastifyInstance } from 'fastify';
import {
  withCommandAttributionBoundary,
  withSessionSql,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError, requireVisibleResult } from '../../foundation/errors.js';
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
 * How a stranger finds a program and what happens next: the public list, the
 * questions and interest people send without an account, what staff do about
 * them, and where everyone came from.
 */

const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
  429: errorSchema,
} as const;
const security = [{ bearerAuth: [] }];
const tags = ['CRM'];
const text = { type: 'string' } as const;
const optionalText = { type: 'string', nullable: true } as const;
const flag = { type: 'boolean' } as const;
const count = { type: 'integer', minimum: 0 } as const;
const day = { type: 'string', format: 'date' } as const;
const timestamp = { type: 'string', format: 'date-time' } as const;
const optionalTime = { ...timestamp, nullable: true } as const;
const optionalDay = { ...day, nullable: true } as const;
const optionalId = { ...uuidSchema, nullable: true } as const;
const operationParams = recordSchemaOf({ operationId: uuidSchema });
const programParams = recordSchemaOf({ programId: uuidSchema });
const prospectParams = recordSchemaOf({
  operationId: uuidSchema,
  prospectId: uuidSchema,
});
const statuses = [
  'new',
  'contacted',
  'qualified',
  'converted',
  'closed',
] as const;
const askedKinds = ['question', 'interest', 'event', 'website'] as const;
const followUpKinds = ['email', 'call', 'conversation', 'note'] as const;
const followUpStatuses = ['contacted', 'qualified', 'closed'] as const;

const originPart = { type: 'string', maxLength: 200 } as const;
const originSchema = {
  ...recordSchemaOf(
    {
      source: originPart,
      medium: originPart,
      campaign: originPart,
      referrer: originPart,
    },
    ['source', 'medium', 'campaign', 'referrer'],
  ),
  description:
    'Where the visitor came from: the words of the link they followed, or the name of the website that sent them. Never a full address, and nothing about the visitor.',
} as const;
type Origin = Partial<
  Record<'source' | 'medium' | 'campaign' | 'referrer', string>
>;

const contactFields = {
  name: { type: 'string', minLength: 1, maxLength: 160 },
  email: { type: 'string', minLength: 3, maxLength: 200 },
  origin: originSchema,
  idempotencyKey: idempotencyKeySchema,
} as const;
const receiptSchema = recordSchemaOf({
  inquiryId: uuidSchema,
  submittedAt: timestamp,
});

interface ProgramRow {
  program_id: string;
  title: string;
  organization_name: string;
  summary: string | null;
  next_starts_at: Date | null;
  open_now: boolean;
  closes_at: Date | null;
  time_zone: string | null;
}
interface ReceiptRow {
  inquiry_id: string;
  submitted_at: Date;
}
interface ContactJson {
  acceptsQuestions: boolean;
  organizationName: string;
  consentText: string;
  moreEvents: boolean;
  events: {
    eventId: string;
    title: string;
    description: string | null;
    startsAt: string;
    endsAt: string;
    timeZone: string;
    siteName: string | null;
  }[];
}
interface RecordJson {
  prospectId: string;
  email: string;
  status: (typeof statuses)[number];
  mayFollow: boolean;
  applied: boolean;
  enrolled: boolean;
  nextOn: string | null;
  olderHidden: boolean;
  asked: {
    entryId: string;
    askedAt: string;
    kind: (typeof askedKinds)[number];
    name: string;
    message: string | null;
    programId: string | null;
    programTitle: string | null;
    eventTitle: string | null;
    keepInformed: boolean;
    updatesStopped: boolean;
    source: string;
    medium: string;
    campaign: string;
  }[];
  followUps: {
    followUpId: string;
    recordedAt: string;
    kind: (typeof followUpKinds)[number];
    note: string;
    status: (typeof followUpStatuses)[number];
    nextOn: string | null;
    authorName: string;
  }[];
}

interface ReachJson {
  from: string;
  to: string;
  pages: { programId: string; programTitle: string }[];
  sources: {
    programId: string;
    programTitle: string;
    known: boolean;
    source: string;
    medium: string;
    campaign: string;
    visits: number;
    asked: number;
    applied: number;
    enrolled: number;
  }[];
}

const iso = (value: string) => new Date(value).toISOString();
/** A function that found nothing answers with an empty value. */
function visible<T>(value: T | null | undefined): T {
  return requireVisibleResult(
    value === null || value === undefined ? [] : [value],
  );
}
const sitemapPage = 1_000;

function xmlText(value: string): string {
  return value.replace(
    /[<>&'"]/g,
    (character) => `&#${character.charCodeAt(0)};`,
  );
}

export function registerProgramInterestRoutes(
  server: FastifyInstance,
  database: Database,
  publicAppOrigin: string | undefined,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const readPublic = <Row extends object>(query: string, values: unknown[]) =>
    database.run(
      { readOnly: true },
      async (sql) => (await sql.query<Row>(query, values)).rows,
    );
  const writePublic = <Row extends object>(query: string, values: unknown[]) =>
    database.run({ readOnly: false }, async (sql) =>
      requireVisibleResult((await sql.query<Row>(query, values)).rows),
    );
  const readStaff = <Row extends object>(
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
  const origin = (value: Origin | undefined) => JSON.stringify(value ?? {});

  app.get(
    '/api/v1/public/programs',
    {
      schema: {
        operationId: 'listPublicPrograms',
        tags,
        summary: 'Programs with a live public page',
        description:
          'Every program whose organization put its page live, by title. No sign-in needed.',
        security: [],
        querystring: {
          ...pageQuerySchema,
          properties: {
            ...pageQuerySchema.properties,
            search: { type: 'string', maxLength: 120 },
          },
        },
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              programId: uuidSchema,
              title: text,
              organizationName: text,
              summary: optionalText,
              nextStartsAt: optionalTime,
              openNow: {
                ...flag,
                description: 'Anyone can apply or join today.',
              },
              closesAt: optionalTime,
              timeZone: optionalText,
            }),
          ),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      const { limit, fetchLimit, after } = pageInput(request.query);
      const rows = await readPublic<ProgramRow>(
        'SELECT * FROM becomuna_auth.public_programs($1,$2,$3)',
        [request.query.search ?? null, fetchLimit, after],
      );
      reply.header('Cache-Control', 'no-store');
      return pageOf(
        rows.map((row) => ({
          programId: row.program_id,
          title: row.title,
          organizationName: row.organization_name,
          summary: row.summary,
          nextStartsAt: instant(row.next_starts_at),
          openNow: row.open_now,
          closesAt: instant(row.closes_at),
          timeZone: row.time_zone,
        })),
        limit,
        (item) => item.programId,
      );
    },
  );

  app.get(
    '/api/v1/public/deployments/:deploymentId/program',
    {
      schema: {
        operationId: 'findPublicProgramOfOffering',
        tags,
        description:
          'The live public program page an offering is listed on, so a shared link to the offering opens for someone who has not signed in.',
        security: [],
        params: recordSchemaOf({ deploymentId: uuidSchema }),
        response: { 200: programParams, ...errors },
      },
    },
    async (request, reply) => {
      const [row] = await readPublic<{ program_id: string | null }>(
        'SELECT becomuna_auth.public_deployment_program($1) AS program_id',
        [request.params.deploymentId],
      );
      reply.header('Cache-Control', 'no-store');
      return { programId: visible(row?.program_id) };
    },
  );

  app.get(
    '/api/v1/public/programs/:programId/contact',
    {
      schema: {
        operationId: 'getPublicProgramContact',
        tags,
        description:
          'What a visitor of a live program page can do besides applying: ask a question, hear when places open, and sign up for the next information events. No staff member is named.',
        security: [],
        params: programParams,
        response: {
          200: recordSchemaOf({
            acceptsQuestions: {
              ...flag,
              description:
                'False when nobody at the organization does enrollment, so nobody would read a question.',
            },
            organizationName: text,
            consentText: {
              ...text,
              description:
                'The wording a person agrees to when they ask to be emailed about the program.',
            },
            events: {
              type: 'array',
              items: recordSchemaOf({
                eventId: uuidSchema,
                title: text,
                description: optionalText,
                startsAt: timestamp,
                endsAt: timestamp,
                timeZone: text,
                siteName: optionalText,
              }),
            },
            moreEvents: flag,
          }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      const [row] = await readPublic<{ contact: ContactJson | null }>(
        'SELECT becomuna_auth.public_program_contact($1) AS contact',
        [request.params.programId],
      );
      const contact = visible(row?.contact);
      reply.header('Cache-Control', 'no-store');
      return {
        ...contact,
        events: contact.events.map((event) => ({
          ...event,
          startsAt: iso(event.startsAt),
          endsAt: iso(event.endsAt),
        })),
      };
    },
  );

  app.post(
    '/api/v1/public/programs/:programId/inquiries',
    {
      schema: {
        operationId: 'submitProgramInquiry',
        tags,
        description:
          'Someone without an account asks a question about a program, or asks to be emailed about it, or both. The enrollment staff of the organization see it at once. Nothing says whether the address is known.',
        security: [],
        params: programParams,
        body: recordSchemaOf(
          {
            ...contactFields,
            deploymentId: uuidSchema,
            message: { type: 'string', maxLength: 4000 },
            keepInformed: flag,
          },
          ['origin', 'deploymentId', 'message'],
        ),
        response: { 200: receiptSchema, ...errors },
      },
    },
    async (request) => {
      const { programId } = request.params;
      const { body } = request;
      const row = await writePublic<ReceiptRow>(
        'SELECT inquiry_id, submitted_at FROM becomuna_auth.submit_program_inquiry($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          deterministicId([
            'program-inquiry',
            programId.toLowerCase(),
            body.email.trim().toLowerCase(),
            body.idempotencyKey,
          ]),
          programId,
          body.deploymentId ?? null,
          body.name,
          body.email,
          body.message ?? null,
          body.keepInformed,
          origin(body.origin),
        ],
      );
      return {
        inquiryId: row.inquiry_id,
        submittedAt: instant(row.submitted_at),
      };
    },
  );

  app.post(
    '/api/v1/public/events/:eventId/guests',
    {
      schema: {
        operationId: 'registerPublicEventGuest',
        tags,
        description:
          'Someone without an account signs up for a public event. They are an accepted guest of it: the email with the calendar file, news of changes and the link to decline are those of every outside guest. Signing up again changes nothing.',
        security: [],
        params: recordSchemaOf({ eventId: uuidSchema }),
        body: recordSchemaOf({ ...contactFields, programId: uuidSchema }, [
          'origin',
          'programId',
        ]),
        response: { 200: receiptSchema, ...errors },
      },
    },
    async (request) => {
      const { eventId } = request.params;
      const { body } = request;
      const row = await writePublic<ReceiptRow>(
        'SELECT inquiry_id, submitted_at FROM becomuna_auth.register_public_event_guest($1,$2,$3,$4,$5,$6)',
        [
          deterministicId([
            'event-guest',
            eventId.toLowerCase(),
            body.email.trim().toLowerCase(),
            body.idempotencyKey,
          ]),
          eventId,
          body.programId ?? null,
          body.name,
          body.email,
          origin(body.origin),
        ],
      );
      return {
        inquiryId: row.inquiry_id,
        submittedAt: instant(row.submitted_at),
      };
    },
  );

  app.post(
    '/api/v1/public/programs/:programId/visits',
    {
      schema: {
        operationId: 'recordProgramPageVisit',
        tags,
        description:
          'Counts one opening of a live program page under where the visitor came from. Nothing about the visitor is kept.',
        security: [],
        params: programParams,
        body: recordSchemaOf({ origin: originSchema }, ['origin']),
        response: { 200: recordSchemaOf({ counted: flag }), ...errors },
      },
    },
    async (request) => {
      const row = await writePublic<{ counted: boolean }>(
        'SELECT becomuna_auth.record_program_page_visit($1,$2) AS counted',
        [request.params.programId, origin(request.body.origin)],
      );
      visible(row.counted || null);
      return { counted: true };
    },
  );

  app.post(
    '/api/v1/me/program-arrivals',
    {
      schema: {
        operationId: 'recordProgramArrival',
        tags,
        description:
          'Remembers where the signed-in person came from when they first opened an offering. Later calls for the same offering change nothing.',
        security,
        body: recordSchemaOf({
          deploymentId: uuidSchema,
          origin: originSchema,
        }),
        response: { 200: recordSchemaOf({ recorded: flag }), ...errors },
      },
    },
    async (request) => {
      await command<{ recorded: boolean }>(
        request.headers.authorization,
        'SELECT becomuna_auth.record_program_arrival($1,$2,$3,$4) AS recorded',
        [request.body.deploymentId, origin(request.body.origin)],
      );
      return { recorded: true };
    },
  );

  app.get(
    '/api/v1/operations/:operationId/prospects',
    {
      schema: {
        operationId: 'listProspectsWhoAsked',
        tags,
        description:
          'Everyone who asked about a program of the organization or signed up for its events without an account, the latest question first, for enrollment staff. Questions from the website form are included.',
        security,
        params: operationParams,
        querystring: {
          ...pageQuerySchema,
          properties: {
            ...pageQuerySchema.properties,
            show: {
              type: 'string',
              enum: ['open', 'new', 'due', 'all'],
              description:
                'open: not closed, and has not applied or enrolled. new: nobody has recorded a follow-up. due: the day to look again has come.',
            },
            search: { type: 'string', maxLength: 120 },
          },
        },
        response: {
          200: collectionSchemaOf(
            recordSchemaOf({
              prospectId: uuidSchema,
              name: text,
              email: text,
              status: { type: 'string', enum: statuses },
              askedAt: timestamp,
              timesAsked: count,
              kind: { type: 'string', enum: askedKinds },
              message: optionalText,
              programTitle: optionalText,
              eventTitle: optionalText,
              source: text,
              campaign: text,
              nextOn: optionalDay,
              due: flag,
              lastFollowUpAt: optionalTime,
              applied: flag,
              enrolled: flag,
              mayFollow: flag,
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) => {
      const { limit, fetchLimit, after } = pageInput(request.query);
      const rows = await readStaff<{
        prospect_id: string;
        name: string;
        email: string;
        status: (typeof statuses)[number];
        asked_at: Date;
        times_asked: number;
        kind: (typeof askedKinds)[number];
        message: string | null;
        program_title: string | null;
        event_title: string | null;
        source: string;
        campaign: string;
        next_on: string | null;
        due: boolean;
        last_follow_up_at: Date | null;
        applied: boolean;
        enrolled: boolean;
        may_follow: boolean;
      }>(
        request.headers.authorization,
        `SELECT prospect_id, name, email, status, asked_at, times_asked, kind, message, program_title,
                event_title, source, campaign, next_on::text, due, last_follow_up_at, applied, enrolled, may_follow
           FROM becomuna_auth.list_prospects($1,$2,$3,$4,$5)`,
        [
          request.params.operationId,
          request.query.show ?? 'open',
          request.query.search ?? null,
          fetchLimit,
          after,
        ],
      );
      return pageOf(
        rows.map((row) => ({
          prospectId: row.prospect_id,
          name: row.name,
          email: row.email,
          status: row.status,
          askedAt: instant(row.asked_at),
          timesAsked: row.times_asked,
          kind: row.kind,
          message: row.message,
          programTitle: row.program_title,
          eventTitle: row.event_title,
          source: row.source,
          campaign: row.campaign,
          nextOn: row.next_on,
          due: row.due,
          lastFollowUpAt: instant(row.last_follow_up_at),
          applied: row.applied,
          enrolled: row.enrolled,
          mayFollow: row.may_follow,
        })),
        limit,
        (item) => item.prospectId,
      );
    },
  );

  app.get(
    '/api/v1/operations/:operationId/prospects/:prospectId',
    {
      schema: {
        operationId: 'getProspectWhoAsked',
        tags,
        description:
          'Everything one person asked and everything staff did about it, newest first, for enrollment staff.',
        security,
        params: prospectParams,
        response: {
          200: recordSchemaOf({
            prospectId: uuidSchema,
            email: text,
            status: { type: 'string', enum: statuses },
            mayFollow: flag,
            applied: flag,
            enrolled: flag,
            nextOn: optionalDay,
            olderHidden: {
              ...flag,
              description:
                'More than 100 questions or follow-ups are recorded; the newest 100 of each are here.',
            },
            asked: {
              type: 'array',
              items: recordSchemaOf({
                entryId: uuidSchema,
                askedAt: timestamp,
                kind: { type: 'string', enum: askedKinds },
                name: text,
                message: optionalText,
                programId: optionalId,
                programTitle: optionalText,
                eventTitle: optionalText,
                keepInformed: flag,
                updatesStopped: flag,
                source: text,
                medium: text,
                campaign: text,
              }),
            },
            followUps: {
              type: 'array',
              items: recordSchemaOf({
                followUpId: uuidSchema,
                recordedAt: timestamp,
                kind: { type: 'string', enum: followUpKinds },
                note: text,
                status: { type: 'string', enum: followUpStatuses },
                nextOn: optionalDay,
                authorName: text,
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const [row] = await readStaff<{ record: RecordJson | null }>(
        request.headers.authorization,
        'SELECT becomuna_auth.prospect_record($1,$2) AS record',
        [request.params.operationId, request.params.prospectId],
      );
      const record = visible(row?.record);
      return {
        ...record,
        asked: record.asked.map((entry) => ({
          ...entry,
          askedAt: iso(entry.askedAt),
        })),
        followUps: record.followUps.map((entry) => ({
          ...entry,
          recordedAt: iso(entry.recordedAt),
        })),
      };
    },
  );

  app.post(
    '/api/v1/operations/:operationId/prospects/:prospectId/follow-ups',
    {
      schema: {
        operationId: 'recordProspectFollowUp',
        tags,
        description:
          'Enrollment staff write down what they did about someone who asked, where that person stands and, if needed, the day to look again. It sends nothing.',
        security,
        params: prospectParams,
        body: recordSchemaOf(
          {
            kind: { type: 'string', enum: followUpKinds },
            note: { type: 'string', minLength: 1, maxLength: 2000 },
            status: { type: 'string', enum: followUpStatuses },
            nextOn: day,
            idempotencyKey: idempotencyKeySchema,
          },
          ['nextOn'],
        ),
        response: {
          200: recordSchemaOf({
            followUpId: uuidSchema,
            recordedAt: timestamp,
            status: { type: 'string', enum: followUpStatuses },
            nextOn: optionalDay,
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const { operationId, prospectId } = request.params;
      const { kind, note, status, nextOn, idempotencyKey } = request.body;
      const row = await command<{
        follow_up_id: string;
        recorded_at: Date;
        status: (typeof followUpStatuses)[number];
        next_on: string | null;
      }>(
        request.headers.authorization,
        `SELECT follow_up_id, recorded_at, status, next_on::text
           FROM becomuna_auth.record_prospect_follow_up($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          operationId,
          prospectId,
          deterministicId([
            'prospect-follow-up',
            prospectId.toLowerCase(),
            idempotencyKey,
          ]),
          kind,
          note,
          status,
          nextOn ?? null,
        ],
      );
      return {
        followUpId: row.follow_up_id,
        recordedAt: instant(row.recorded_at),
        status: row.status,
        nextOn: row.next_on,
      };
    },
  );

  app.get(
    '/api/v1/operations/:operationId/program-reach',
    {
      schema: {
        operationId: 'getProgramReach',
        tags,
        description:
          'For each program of the organization and each place visitors came from: page visits, people who asked, people who applied and people who enrolled in a period, both days included. Without days, the last 30 days of the institution. A person counts once in each column, under where they came from first. For enrollment staff.',
        security,
        params: operationParams,
        querystring: {
          ...recordSchemaOf({ from: day, to: day }, ['from', 'to']),
        },
        response: {
          200: recordSchemaOf({
            from: day,
            to: day,
            pages: {
              type: 'array',
              description: 'Programs with a public page people can open today.',
              items: recordSchemaOf({
                programId: uuidSchema,
                programTitle: text,
              }),
            },
            sources: {
              type: 'array',
              items: recordSchemaOf({
                programId: uuidSchema,
                programTitle: text,
                known: {
                  ...flag,
                  description:
                    'False for people whose way here was not recorded.',
                },
                source: {
                  ...text,
                  description: 'Empty when they came directly.',
                },
                medium: text,
                campaign: text,
                visits: count,
                asked: count,
                applied: count,
                enrolled: count,
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const { from, to } = request.query;
      if (from && to && to < from)
        throw new ApiError(
          400,
          'invalid_request',
          'The last day comes before the first day.',
        );
      const [row] = await readStaff<{ report: ReachJson | null }>(
        request.headers.authorization,
        'SELECT becomuna_auth.program_reach_report($1,$2,$3) AS report',
        [request.params.operationId, from ?? null, to ?? null],
      );
      return visible(row?.report);
    },
  );

  // For search engines, opened through the web app's own address. Not part of
  // the JSON API.
  app.get(
    '/public/sitemap.xml',
    { schema: { hide: true } },
    async (_request, reply) => {
      if (!publicAppOrigin)
        throw new ApiError(
          404,
          'not_found',
          'This server has no public web address.',
        );
      const addresses = [`${publicAppOrigin}/public/programs`];
      let after: string | null = null;
      // Search engines read at most 50,000 addresses from one list.
      do {
        const rows: ProgramRow[] = await readPublic<ProgramRow>(
          'SELECT * FROM becomuna_auth.public_programs($1,$2,$3)',
          [null, sitemapPage, after],
        );
        addresses.push(
          ...rows.map(
            (row) => `${publicAppOrigin}/public/programs/${row.program_id}`,
          ),
        );
        after =
          rows.length === sitemapPage
            ? (rows.at(-1)?.program_id ?? null)
            : null;
      } while (after && addresses.length < 49_000);
      return reply
        .headers({
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
        })
        .send(
          `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${addresses
            .map((address) => `<url><loc>${xmlText(address)}</loc></url>`)
            .join('\n')}\n</urlset>\n`,
        );
    },
  );
}
