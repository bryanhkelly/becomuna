import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { ApiError } from './errors.js';

export const errorSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['code', 'message', 'correlationId'],
  properties: {
    code: { type: 'string' },
    message: { type: 'string' },
    correlationId: { type: 'string' },
    details: {
      type: 'object',
      additionalProperties: false,
      properties: {
        fields: {
          type: 'object',
          additionalProperties: {
            type: 'array',
            items: { type: 'string' },
          },
        },
      },
    },
  },
} as const;

export const uuidPattern =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export const uuidSchema = {
  type: 'string',
  pattern: uuidPattern.source,
} as const;

/** Names a child whose record a verified guardian reads as themself. */
export const learnerIdSchema = {
  ...uuidSchema,
  description:
    'The learner the record is about. A guardian the school has verified names their child. Without it, the signed-in person or the one they act for.',
} as const;

/** An appointment's title, wherever it is given. */
export const appointmentTitleSchema = {
  type: 'string',
  minLength: 1,
  maxLength: 200,
} as const;

/** The replies an invitation to an appointment or event takes. */
export const invitationReplySchema = {
  type: 'string',
  enum: ['accepted', 'declined', 'tentative'],
} as const;

const nullableUuidSchema = {
  type: 'string',
  pattern: uuidPattern.source,
  nullable: true,
} as const;

export const actorSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['personId', 'givenName', 'familyName'],
  properties: {
    personId: uuidSchema,
    givenName: { type: 'string' },
    familyName: { type: 'string' },
  },
} as const;

export const representationSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['grantId', 'personId', 'givenName', 'familyName', 'grantKind'],
  properties: {
    grantId: uuidSchema,
    personId: uuidSchema,
    givenName: { type: 'string' },
    familyName: { type: 'string' },
    grantKind: { type: 'string' },
    purpose: { type: 'string', nullable: true },
  },
} as const;

export const contextGrantSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'grantId',
    'representedPersonId',
    'givenName',
    'familyName',
    'grantKind',
  ],
  properties: {
    grantId: uuidSchema,
    representedPersonId: uuidSchema,
    givenName: { type: 'string' },
    familyName: { type: 'string' },
    grantKind: { type: 'string' },
    purpose: { type: 'string', nullable: true },
  },
} as const;

export const workspaceSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'state',
    'organizationId',
    'organizationName',
    'operationId',
    'operationName',
    'siteId',
    'siteName',
    'siteScoped',
    'roles',
    'capabilities',
    'operationIds',
  ],
  properties: {
    state: {
      type: 'string',
      enum: ['none', 'resolved', 'selection_required'],
    },
    organizationId: nullableUuidSchema,
    organizationName: { type: 'string', nullable: true },
    operationId: nullableUuidSchema,
    operationName: { type: 'string', nullable: true },
    siteId: nullableUuidSchema,
    siteName: { type: 'string', nullable: true },
    // Authority is narrowed to siteId (an explicit selection or site-assigned
    // roles). Otherwise siteId is resolved placement metadata only.
    siteScoped: { type: 'boolean' },
    // A site leader's program runs at their site only, so they may work on
    // the whole of it.
    siteRunsOperation: { type: 'boolean' },
    // The zone that decides which day it is here: the site's when authority
    // is narrowed to one, else the program's, else the organization's.
    timeZone: { type: 'string', nullable: true },
    roles: { type: 'array', items: { type: 'string' } },
    capabilities: { type: 'array', items: { type: 'string' } },
    // Operations this session may select; the directory can list others.
    operationIds: { type: 'array', items: uuidSchema },
  },
} as const;

export const organizationSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['organizationId', 'name'],
  properties: {
    organizationId: uuidSchema,
    name: { type: 'string' },
    // What opens there, so a link can change to the workspace it belongs to.
    roles: { type: 'array', items: { type: 'string' } },
    experiences: {
      type: 'array',
      items: { type: 'string', enum: ['learner', 'family'] },
    },
    operationIds: { type: 'array', items: uuidSchema },
  },
} as const;

// Purpose flags recognized by the current guardian owner commands. The
// historical learning flag is retained for compatibility; it does not
// substitute for the explicit instruction or gradebook permission flags.
const guardianPurposeFlag = { type: 'boolean' } as const;
export const guardianAuthorityScopeSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    academic_records: guardianPurposeFlag,
    credentials: guardianPurposeFlag,
    attendance: guardianPurposeFlag,
    conference: guardianPurposeFlag,
    custody: guardianPurposeFlag,
    enrollment: guardianPurposeFlag,
    gradebook: guardianPurposeFlag,
    health: guardianPurposeFlag,
    instruction: guardianPurposeFlag,
    learning: guardianPurposeFlag,
    purchase: guardianPurposeFlag,
    support: guardianPurposeFlag,
  },
} as const;

// Run before Fastify/Ajv coercion: an authorization flag must be a JSON
// boolean, never a string or number that is converted into one.
export function assertGuardianAuthorityScope(value: unknown): void {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.entries(value).some(
      ([key, flag]) =>
        !Object.hasOwn(guardianAuthorityScopeSchema.properties, key) ||
        typeof flag !== 'boolean',
    )
  ) {
    throw new ApiError(
      400,
      'invalid_request',
      'Guardian authority scope must contain recognized boolean purpose flags.',
    );
  }
}

export const idempotencyKeySchema = {
  type: 'string',
  pattern: '^[A-Za-z0-9._:-]{8,128}$',
} as const;

export function collectionSchemaOf<const T extends object>(item: T) {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['items', 'nextCursor'],
    properties: {
      items: { type: 'array', items: item },
      nextCursor: { type: 'string', nullable: true },
    },
  } as const;
}

export const pageQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    limit: { type: 'integer', minimum: 1, maximum: 99 },
    cursor: { type: 'string', minLength: 1, maxLength: 200 },
  },
} as const;

export function encodeCursor(id: string): string {
  return Buffer.from(id, 'utf8').toString('base64url');
}

export function decodeCursor(cursor: string): string {
  let decoded = '';
  try {
    decoded = Buffer.from(cursor, 'base64url').toString('utf8');
  } catch {
    decoded = '';
  }
  if (!uuidPattern.test(decoded) || encodeCursor(decoded) !== cursor) {
    throw new ApiError(
      400,
      'invalid_request',
      'The request could not be validated.',
      {
        fields: { cursor: ['must be an opaque cursor'] },
      },
    );
  }
  return decoded;
}

export function pageOf<T>(
  rows: T[],
  limit: number,
  cursorOf: (row: T) => string,
): { items: T[]; nextCursor: string | null } {
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  const nextCursor =
    rows.length > limit && last ? encodeCursor(cursorOf(last)) : null;
  return { items, nextCursor };
}

export function limitOf(value: unknown, fallback = 50): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return fallback;
  }
  return Math.min(99, Math.max(1, value));
}

export function sendError(
  reply: FastifyReply,
  request: FastifyRequest,
  error: ApiError,
): FastifyReply {
  if (error.headers) {
    void reply.headers(error.headers);
  }
  return reply.status(error.statusCode).send({
    code: error.code,
    message: error.message,
    correlationId: request.id,
    ...(error.details ? { details: error.details } : {}),
  });
}

export function installErrorHandler(
  handler: (
    error: FastifyError,
    request: FastifyRequest,
    reply: FastifyReply,
  ) => void,
): typeof handler {
  return handler;
}

export function validationFields(
  error: FastifyError,
): Record<string, string[]> | undefined {
  const entries = error.validation;
  if (!entries || entries.length === 0) {
    return undefined;
  }
  const fields: Record<string, string[]> = {};
  for (const entry of entries) {
    const path =
      typeof entry.instancePath === 'string' && entry.instancePath.length > 1
        ? entry.instancePath.slice(1).replaceAll('/', '.')
        : 'request';
    const current = fields[path] ?? [];
    current.push(entry.message ?? 'is invalid');
    fields[path] = current;
  }
  return fields;
}

export function numericText(value: unknown): string {
  if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value)) {
    return value;
  }
  throw new ApiError(500, 'internal_error', 'An unexpected error occurred.');
}

export function selectedOrganization(
  request: FastifyRequest,
): string | undefined {
  const header = request.headers['x-becomuna-organization'];
  if (header === undefined) {
    return undefined;
  }
  const value = Array.isArray(header) ? header[0] : header;
  if (!value || !uuidPattern.test(value)) {
    throw new ApiError(
      400,
      'invalid_request',
      'The organization selection is invalid.',
      {
        fields: { 'X-Becomuna-Organization': ['uuid'] },
      },
    );
  }
  return value;
}

export function assertIdempotencyKey(
  request: FastifyRequest,
  resourceId: string,
): void {
  const header = request.headers['idempotency-key'];
  if (header === undefined) {
    return;
  }
  const value = Array.isArray(header) ? header[0] : header;
  if (value !== resourceId) {
    throw new ApiError(
      400,
      'invalid_request',
      'The idempotency key does not match the resource.',
      { fields: { 'Idempotency-Key': ['resource id'] } },
    );
  }
}

export function instant(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'string') {
    return new Date(value).toISOString();
  }
  throw new ApiError(500, 'internal_error', 'An unexpected error occurred.');
}

/** Parse a required instant from request input with field-scoped validation. */
export function parseInstant(value: string, field: string): Date {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new ApiError(
      400,
      'invalid_request',
      'The request could not be validated.',
      { fields: { [field]: ['must be an instant'] } },
    );
  }
  return date;
}

/** An exact object schema: every property is required unless named optional. */
export function recordSchemaOf<
  const T extends Record<string, object>,
  const O extends keyof T & string = never,
>(properties: T, optional: readonly O[] = []) {
  return {
    type: 'object',
    additionalProperties: false,
    required: Object.keys(properties).filter(
      (key) => !(optional as readonly string[]).includes(key),
    ) as Exclude<keyof T & string, O>[],
    properties,
  } as const;
}

/** Decode the canonical cursor and bound the requested collection page. */
export function pageInput(query: { limit?: number; cursor?: string }) {
  const limit = limitOf(query.limit);
  return {
    limit,
    fetchLimit: limit + 1,
    after: query.cursor ? decodeCursor(query.cursor) : null,
  };
}

/** Bound a page when the API accepts a raw UUID `after` key instead of an opaque cursor. */
export function pageInputAfter(query: {
  limit?: number;
  after?: string | null;
}) {
  const limit = limitOf(query.limit);
  return {
    limit,
    fetchLimit: limit + 1,
    after: query.after ?? null,
  };
}

/** Paginate a fetched page but expose `nextCursor` as a raw UUID. */
export function pageOfUuid<T>(
  rows: T[],
  limit: number,
  cursorOf: (row: T) => string,
): { items: T[]; nextCursor: string | null } {
  const page = pageOf(rows, limit, cursorOf);
  return {
    items: page.items,
    nextCursor: page.nextCursor ? decodeCursor(page.nextCursor) : null,
  };
}

/** A selected workspace must be the organization the path names. */
export function assertOrganization(
  header: string | undefined,
  organizationId: string,
) {
  if (header && header !== organizationId) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
}

/** Whether the runtime knows this IANA time zone. */
export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
