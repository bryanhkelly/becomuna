import type { FastifyInstance } from 'fastify';
import {
  withCommandAttributionBoundary,
  withSessionSql,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError } from '../../foundation/errors.js';
import {
  errorSchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';

/**
 * What staff set around an offered program (its sites and the seats for each
 * grade), and what an applicant still has to do.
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
const deploymentParams = recordSchemaOf({ deploymentId: uuidSchema });
const applicationParams = recordSchemaOf({ applicationId: uuidSchema });
const count = { type: 'integer', minimum: 0 } as const;
const flag = { type: 'boolean' } as const;
const level = { type: 'string', minLength: 1, maxLength: 80 } as const;

const siteList = recordSchemaOf({
  items: {
    type: 'array',
    items: recordSchemaOf({
      siteId: uuidSchema,
      name: { type: 'string' },
      delivers: flag,
      recorded: {
        ...flag,
        description:
          'Chosen by staff. A site can deliver a program without it when it is the only one.',
      },
      inUse: { ...flag, description: 'Classes of this program meet here.' },
    }),
  },
});
const levelList = recordSchemaOf({
  items: {
    type: 'array',
    items: recordSchemaOf({
      level,
      seats: count,
      taken: count,
      waiting: count,
    }),
  },
});

export function registerProgramSupportRoutes(
  server: FastifyInstance,
  database: Database,
): void {
  const app = server.withTypeProvider<SchemaTypes>();
  const notFound = () =>
    new ApiError(404, 'not_found', 'The resource was not found.');

  const sites = (credential: string, deploymentId: string) =>
    withSessionSql(database, credential, true, async (sql) => {
      const { rows } = await sql.query<{
        site_id: string;
        name: string;
        delivers: boolean;
        recorded: boolean;
        in_use: boolean;
      }>('SELECT * FROM becomuna_auth.deployment_site_choices($1)', [
        deploymentId,
      ]);
      if (!rows.length) throw notFound();
      return {
        items: rows.map((row) => ({
          siteId: row.site_id,
          name: row.name,
          delivers: row.delivers,
          recorded: row.recorded,
          inUse: row.in_use,
        })),
      };
    });

  const levels = (credential: string, deploymentId: string) =>
    withSessionSql(database, credential, true, async (sql) => {
      const allowed = await sql.query<{ allowed: boolean }>(
        'SELECT becomuna_auth.may_set_admission_levels($1) AS allowed',
        [deploymentId],
      );
      if (!allowed.rows[0]?.allowed) throw notFound();
      const { rows } = await sql.query<{
        level: string;
        seats: number;
        taken: number;
        waiting: number;
      }>('SELECT * FROM becomuna_auth.admission_level_limits_readback($1)', [
        deploymentId,
      ]);
      return { items: rows };
    });

  app.get(
    '/api/v1/deployments/:deploymentId/sites',
    {
      schema: {
        operationId: 'listDeploymentSites',
        tags: ['Programs'],
        description:
          'The sites of the organization that runs a program, and which of them deliver it. For staff who may offer programs.',
        security,
        params: deploymentParams,
        response: { 200: siteList, ...errors },
      },
    },
    async (request) =>
      sites(
        bearerCredential(request.headers.authorization),
        request.params.deploymentId,
      ),
  );

  app.put(
    '/api/v1/deployments/:deploymentId/sites',
    {
      schema: {
        operationId: 'setDeploymentSites',
        tags: ['Programs'],
        description:
          'Replaces the sites that deliver an offered program. A site where its classes meet cannot be left out.',
        security,
        params: deploymentParams,
        body: recordSchemaOf({
          siteIds: {
            type: 'array',
            items: uuidSchema,
            minItems: 1,
            maxItems: 50,
            uniqueItems: true,
          },
        }),
        response: { 200: siteList, ...errors },
      },
    },
    async (request) => {
      const credential = bearerCredential(request.headers.authorization);
      const { deploymentId } = request.params;
      await withCommandAttributionBoundary(
        database,
        credential,
        false,
        (sql, principal) =>
          sql.query(
            'SELECT becomuna_auth.replace_delivery_sites($1,$2,$3,$4)',
            [
              principal.sessionId,
              principal.digest,
              deploymentId,
              request.body.siteIds,
            ],
          ),
      );
      return sites(credential, deploymentId);
    },
  );

  app.get(
    '/api/v1/deployments/:deploymentId/admission-levels',
    {
      schema: {
        operationId: 'listAdmissionLevels',
        tags: ['Programs'],
        description:
          'The grades or levels with a seat limit, the seats that offers use, and submitted applications waiting for a decision.',
        security,
        params: deploymentParams,
        response: { 200: levelList, ...errors },
      },
    },
    async (request) =>
      levels(
        bearerCredential(request.headers.authorization),
        request.params.deploymentId,
      ),
  );

  app.put(
    '/api/v1/deployments/:deploymentId/admission-levels',
    {
      schema: {
        operationId: 'setAdmissionLevels',
        tags: ['Programs'],
        description:
          'Replaces the seat limits. A lower limit takes back no offer; it stops new ones. An empty list removes every limit.',
        security,
        params: deploymentParams,
        body: recordSchemaOf({
          items: {
            type: 'array',
            maxItems: 60,
            items: recordSchemaOf({
              level,
              seats: { type: 'integer', minimum: 0, maximum: 100000 },
            }),
          },
        }),
        response: { 200: levelList, ...errors },
      },
    },
    async (request) => {
      const credential = bearerCredential(request.headers.authorization);
      const { deploymentId } = request.params;
      const { items } = request.body;
      await withCommandAttributionBoundary(
        database,
        credential,
        false,
        (sql, principal) =>
          sql.query(
            'SELECT becomuna_auth.set_admission_level_limits($1,$2,$3,$4,$5)',
            [
              principal.sessionId,
              principal.digest,
              deploymentId,
              items.map((item) => item.level),
              items.map((item) => item.seats),
            ],
          ),
      );
      return levels(credential, deploymentId);
    },
  );

  app.get(
    '/api/v1/applications/:applicationId/checklist',
    {
      schema: {
        operationId: 'getApplicationChecklist',
        tags: ['Programs'],
        description:
          'What is left before the learner starts, read from the records themselves, and the grades or levels an applicant can choose. Empty once an application is withdrawn or refused.',
        security,
        params: applicationParams,
        response: {
          200: recordSchemaOf({
            levels: { type: 'array', items: { type: 'string' } },
            items: {
              type: 'array',
              items: recordSchemaOf({
                item: {
                  type: 'string',
                  enum: [
                    'birth_date',
                    'signature',
                    'documents',
                    'references',
                    'submission',
                    'information',
                    'decision',
                    'conditions',
                    'offer',
                    'class',
                  ],
                },
                status: {
                  type: 'string',
                  enum: ['done', 'todo', 'waiting'],
                  description:
                    'todo is for the applicant or their guardian, waiting for the school or a person asked for a reference.',
                },
                openCount: count,
              }),
            },
          }),
          ...errors,
        },
      },
    },
    async (request) =>
      withSessionSql(
        database,
        bearerCredential(request.headers.authorization),
        true,
        async (sql) => {
          const id = [request.params.applicationId];
          const access = await sql.query(
            'SELECT 1 FROM becomuna_auth.application_details_readback($1)',
            id,
          );
          if (!access.rows.length) throw notFound();
          const items = await sql.query<{
            item: string;
            status: string;
            open_count: number;
          }>('SELECT * FROM becomuna_auth.application_checklist($1)', id);
          const choices = await sql.query<{ level: string }>(
            'SELECT level FROM becomuna_auth.application_levels($1) level',
            id,
          );
          return {
            levels: choices.rows.map((row) => row.level),
            items: items.rows.map((row) => ({
              item: row.item,
              status: row.status,
              openCount: row.open_count,
            })),
          };
        },
      ),
  );
}
