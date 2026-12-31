import type { FastifyInstance } from 'fastify';
import { withCommandAttributionBoundary } from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import {
  errorSchema,
  instant,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

/**
 * What a record is connected to and what happened to it. Both start from the
 * rule of the record's own page, and list only what the person may open.
 */

const recordKinds = [
  'program',
  'deployment',
  'class',
  'site',
  'organization',
  'curriculum',
  'application',
] as const;

const relatedKinds = [
  'program',
  'deployment',
  'class',
  'site',
  'curriculum',
  'person',
] as const;

const historyEvents = [
  'application.submitted',
  'application.information_requested',
  'application.information_received',
  'application.note_recorded',
  'application.decided',
  'application.reference_requested',
  'application.reference_reminded',
  'application.reference_withdrawn',
  'program.created',
  'program.published',
  'program.offering_added',
  'program.placed',
  'program.changed',
  'program.page_shown',
  'program.page_hidden',
  'program.review_confirmed',
  'deployment.created',
  'deployment.class_added',
  'deployment.application_changed',
  'deployment.application_dates_set',
  'class.created',
  'class.curriculum_chosen',
  'class.staff_added',
  'class.staff_ended',
  'class.registration_opened',
  'class.registration_closed',
  'class.placed_after_closing',
  'class.age_policy_changed',
  'class.credits_set',
  'curriculum.version_created',
  'curriculum.approved',
  'curriculum.declined',
  'curriculum.approval_withdrawn',
  'curriculum.published',
  'curriculum.withdrawn',
  'site.created',
  'site.status_changed',
  'site.launch_requested',
  'site.launch_approved',
  'site.launch_declined',
  'site.launch_withdrawn',
  'site.website_published',
  'site.website_taken_down',
  'site.details_changed',
  'site.document_recorded',
  'site.document_updated',
  'site.document_archived',
  'organization.created',
  'organization.status_changed',
  'organization.site_added',
  'organization.logo_changed',
  'organization.structure_changed',
  'organization.sign_in_rules_changed',
  'organization.settings_changed',
] as const;

type RecordKind = (typeof recordKinds)[number];

interface RecordRequest {
  kind: RecordKind;
  recordId: string;
  organizationId?: string | undefined;
}

interface RelatedRow {
  kind: string;
  id: string;
  title: string;
  total: number;
}

interface HistoryRow {
  event_key: string;
  happened_at: Date;
  event: string;
  subject: string | null;
  actor_name: string | null;
}

const recordParameters = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'recordId'],
  properties: {
    kind: { type: 'string', enum: recordKinds },
    recordId: uuidSchema,
  },
} as const;

const refusals = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
} as const;

export function createRecordConnectionService(database: Database) {
  const read = <Row, Item>(
    credential: string,
    request: RecordRequest,
    text: string,
    project: (row: Row) => Item,
  ) =>
    withCommandAttributionBoundary(
      database,
      credential,
      true,
      async (sql, principal) => {
        const { rows } = await sql.query(text, [
          principal.sessionId,
          principal.digest,
          request.organizationId ?? null,
          request.kind,
          request.recordId,
        ]);
        return { items: (rows as Row[]).map(project) };
      },
    );
  return {
    related: (credential: string, request: RecordRequest) =>
      read(
        credential,
        request,
        'SELECT * FROM becomuna_auth.related_records($1,$2,$3,$4,$5)',
        (row: RelatedRow) => ({
          kind: row.kind,
          id: row.id,
          title: row.title,
          total: row.total,
        }),
      ),
    history: (credential: string, request: RecordRequest) =>
      read(
        credential,
        request,
        'SELECT * FROM becomuna_auth.record_history($1,$2,$3,$4,$5)',
        (row: HistoryRow) => ({
          key: row.event_key,
          occurredAt: instant(row.happened_at),
          event: row.event,
          subject: row.subject,
          actorName: row.actor_name,
        }),
      ),
  };
}

export function registerRecordConnectionRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createRecordConnectionService(database);

  app.get(
    '/api/v1/me/records/:kind/:recordId/related',
    {
      schema: {
        operationId: 'listRelatedRecords',
        tags: ['People'],
        summary: 'The records connected to one record',
        description:
          'Up to five of each kind, by name, with how many there are. Only for staff who may open the record, and only records they may open too.',
        security: [{ bearerAuth: [] }],
        params: recordParameters,
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['organizationId'],
          properties: { organizationId: uuidSchema },
        },
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                kind: { type: 'string', enum: relatedKinds },
                id: uuidSchema,
                title: { type: 'string' },
                total: {
                  type: 'integer',
                  description: 'How many of this kind the person may open.',
                },
              }),
            },
          }),
          ...refusals,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.related(bearerCredential(request.headers.authorization), {
        ...request.params,
        ...request.query,
      });
    },
  );

  app.get(
    '/api/v1/me/records/:kind/:recordId/history',
    {
      schema: {
        operationId: 'listRecordHistory',
        tags: ['People'],
        summary: 'What happened to one record',
        description:
          'The latest 100 steps, newest first, for anyone who may open the record. Reasons, notes and changed values are never included. An applicant or their guardian sees the steps of their own application without staff names, internal notes or earlier decisions, and leaves out the organization.',
        security: [{ bearerAuth: [] }],
        params: recordParameters,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { organizationId: uuidSchema },
        },
        response: {
          200: recordSchemaOf({
            items: {
              type: 'array',
              items: recordSchemaOf({
                key: {
                  type: 'string',
                  description: 'The same for this step every time it is read.',
                },
                occurredAt: { type: 'string', format: 'date-time' },
                event: { type: 'string', enum: historyEvents },
                subject: {
                  type: 'string',
                  nullable: true,
                  description:
                    'What the step was about: a name, a version, a status, a decision or the part that changed.',
                },
                actorName: {
                  type: 'string',
                  nullable: true,
                  description: 'Who did it, where that was kept.',
                },
              }),
            },
          }),
          ...refusals,
        },
      },
    },
    async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      return service.history(bearerCredential(request.headers.authorization), {
        ...request.params,
        ...request.query,
      });
    },
  );
}
