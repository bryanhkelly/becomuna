import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Database } from '../../foundation/database.js';
import {
  errorSchema,
  recordSchemaOf,
  uuidSchema,
} from '../../foundation/http.js';
import { bearerCredential } from '../../foundation/identity.js';
import type { SchemaTypes } from '../../foundation/schema-types.js';
import { savedViewLists, type FavoriteKind } from './shortcut-filters.js';
import { createShortcutService } from './shortcut-service.js';

const tags = ['People'];
const security = [{ bearerAuth: [] }];
const text = { type: 'string' } as const;
const errors = {
  400: errorSchema,
  401: errorSchema,
  403: errorSchema,
  404: errorSchema,
  409: errorSchema,
  422: errorSchema,
  500: errorSchema,
  503: errorSchema,
} as const;

const listSchema = { type: 'string', enum: savedViewLists } as const;
const kindSchema = {
  type: 'string',
  enum: ['organization', 'class', 'deployment', 'program', 'event', 'person'],
} as const;

const savedViewSchema = recordSchemaOf({
  viewId: uuidSchema,
  list: listSchema,
  name: text,
  filters: {
    type: 'object',
    description:
      'Address parameters of the list and the choice or record id each holds.',
    additionalProperties: text,
  } as const,
});

const savedViewParams = {
  type: 'object',
  additionalProperties: false,
  required: ['viewId'],
  properties: { viewId: uuidSchema },
} as const;

const savedViewBody = {
  type: 'object',
  additionalProperties: false,
  required: ['list', 'name', 'filters'],
  properties: {
    list: listSchema,
    name: { type: 'string', minLength: 1, maxLength: 60, pattern: '\\S' },
    filters: {
      type: 'object',
      minProperties: 1,
      maxProperties: 8,
      additionalProperties: { type: 'string', minLength: 1, maxLength: 64 },
    },
  },
} as const;

const recordNamesSchema = recordSchemaOf({
  items: {
    type: 'array',
    items: recordSchemaOf({
      kind: kindSchema,
      id: uuidSchema,
      organizationId: uuidSchema,
      title: text,
      detail: { type: 'string', nullable: true },
      favorite: { type: 'boolean' },
    }),
  },
});

const favoriteParams = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'recordId'],
  properties: { kind: kindSchema, recordId: uuidSchema },
} as const;

const favoriteState = recordSchemaOf({
  kind: kindSchema,
  id: uuidSchema,
  favorite: { type: 'boolean' },
});

/** The most records named in one request, each written as kind.id. */
const maxNames = 20;
const namedRecord = `(${kindSchema.enum.join('|')})\\.[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}`;

export function registerShortcutRoutes(
  server: FastifyInstance,
  database: Database,
) {
  const app = server.withTypeProvider<SchemaTypes>();
  const service = createShortcutService(database);
  const credential = (request: FastifyRequest) =>
    bearerCredential(request.headers.authorization);

  app.get(
    '/api/v1/me/saved-views',
    {
      schema: {
        operationId: 'listMySavedViews',
        tags,
        security,
        description:
          'The views the reader saved in the workspace they are in, by name. A view is a list and its filters. It is private to the reader, holds no results and gives no access: the list decides again what the reader may see.',
        response: {
          200: recordSchemaOf({
            items: { type: 'array', items: savedViewSchema },
          }),
          ...errors,
        },
      },
    },
    (request) => service.mySavedViews(credential(request)),
  );

  app.put(
    '/api/v1/me/saved-views/:viewId',
    {
      schema: {
        operationId: 'saveMySavedView',
        tags,
        security,
        description:
          "Saves a view with a new id the caller chooses, or renames or changes one of the reader's views. Only the filters its list allows are accepted, never words the reader typed. A list has one view of each name, and a person keeps at most 100 views in a workspace.",
        params: savedViewParams,
        body: savedViewBody,
        response: { 200: savedViewSchema, ...errors },
      },
    },
    (request) =>
      service.saveMyView(
        credential(request),
        request.params.viewId,
        request.body,
      ),
  );

  app.delete(
    '/api/v1/me/saved-views/:viewId',
    {
      schema: {
        operationId: 'deleteMySavedView',
        tags,
        security,
        description:
          "Removes one of the reader's views. Removing one that is already gone changes nothing.",
        params: savedViewParams,
        response: {
          200: recordSchemaOf({
            viewId: uuidSchema,
            deleted: { type: 'boolean' },
          }),
          ...errors,
        },
      },
    },
    (request) =>
      service.deleteMyView(credential(request), request.params.viewId),
  );

  app.get(
    '/api/v1/me/favorites',
    {
      schema: {
        operationId: 'listMyFavorites',
        tags,
        security,
        description:
          'The records the reader marked as favorites in the workspace they are in, newest first, at most 50. Each name is read now, as its own page would show it; a record the reader may no longer open is left out.',
        response: { 200: recordNamesSchema, ...errors },
      },
    },
    (request) => service.myFavorites(credential(request)),
  );

  app.put(
    '/api/v1/me/favorites/:kind/:recordId',
    {
      schema: {
        operationId: 'setMyFavorite',
        tags,
        security,
        description:
          'Marks a record the reader may open as a favorite, or gives a favorite up. Only the kind and id are kept. A record the reader may not open is answered as not found.',
        params: favoriteParams,
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['favorite'],
          properties: { favorite: { type: 'boolean' } },
        } as const,
        response: { 200: favoriteState, ...errors },
      },
    },
    (request) =>
      service.setMyFavorite(
        credential(request),
        request.params.kind,
        request.params.recordId,
        request.body.favorite,
      ),
  );

  app.get(
    '/api/v1/me/record-names',
    {
      schema: {
        operationId: 'listMyRecordNames',
        tags,
        security,
        description:
          'The names of records the caller already has the kind and id of, such as those the reader opened lately, and whether each is a favorite. Records the reader may not open are left out, without saying which.',
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['records'],
          properties: {
            records: {
              type: 'string',
              description: `Up to ${maxNames} records as kind.id, separated by commas.`,
              minLength: 1,
              maxLength: 1000,
              pattern: `^${namedRecord}(,${namedRecord}){0,${maxNames - 1}}$`,
            },
          },
        } as const,
        response: { 200: recordNamesSchema, ...errors },
      },
    },
    (request) =>
      service.myRecordNames(
        credential(request),
        request.query.records.split(',').map((record) => {
          const [kind = '', id = ''] = record.split('.');
          return { kind: kind as FavoriteKind, id };
        }),
      ),
  );
}
