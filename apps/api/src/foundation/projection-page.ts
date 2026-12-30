import type { Sql } from './database.js';
import { ApiError } from './errors.js';
import { uuidPattern } from './http.js';

export type ProjectionPageQuery = { limit?: number; cursor?: string };
type CursorPart = string | boolean | null;
type CursorKind = 'id' | 'key' | 'time' | 'requiredTime' | 'boolean';

export const projectionPageQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    limit: { type: 'integer', minimum: 1, maximum: 200 },
    cursor: { type: 'string', minLength: 1, maxLength: 512 },
  },
} as const;

export const projectionPageProperties = {
  nextCursor: { type: 'string', nullable: true },
  truncated: { type: 'boolean' },
} as const;

function invalidCursor(): never {
  throw new ApiError(
    400,
    'invalid_request',
    'The request could not be validated.',
    {
      fields: { cursor: ['must be an opaque cursor for this collection'] },
    },
  );
}

/** Keep all six fractional timestamp digits. JavaScript Date would lose the
 * last three, allowing a page boundary to skip or repeat records. */
const timePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
function validPart(value: unknown, kind: CursorKind): value is CursorPart {
  if (kind === 'id')
    return typeof value === 'string' && uuidPattern.test(value);
  // A record's kind and its own identity, such as `transfers:<uuid>`.
  if (kind === 'key')
    return typeof value === 'string' && /^[a-z-]+:[0-9a-f:-]+$/.test(value);
  if (kind === 'boolean') return typeof value === 'boolean';
  if (value === null) return kind === 'time';
  return (
    typeof value === 'string' &&
    timePattern.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 23) === value.slice(0, 23)
  );
}

export function projectionCursor(
  scope: string,
  tuple: readonly CursorPart[],
): string {
  return Buffer.from(JSON.stringify([scope, ...tuple]), 'utf8').toString(
    'base64url',
  );
}

export function readProjectionCursor(
  cursor: string | undefined,
  scope: string,
  kinds: readonly CursorKind[],
): CursorPart[] {
  if (!cursor) return kinds.map(() => null);
  let decoded: unknown;
  try {
    if (cursor.length > 512) return invalidCursor();
    decoded = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    return invalidCursor();
  }
  if (
    !Array.isArray(decoded) ||
    decoded.length !== kinds.length + 1 ||
    decoded[0] !== scope ||
    !kinds.every((kind, i) => validPart(decoded[i + 1], kind)) ||
    projectionCursor(scope, decoded.slice(1) as CursorPart[]) !== cursor
  ) {
    return invalidCursor();
  }
  return decoded.slice(1) as CursorPart[];
}

/** The API deploys before release-first migration 0223. Preserve the previous
 * bounded projection during that window, and report any unavailable tail. The
 * catalog probe is read-only; each projection still enforces actor permissions. */
export async function projectionPage<Row, Item>(
  sql: Sql,
  query: ProjectionPageQuery,
  scope: string,
  kinds: readonly CursorKind[],
  signature: string,
  load: (fetchLimit: number, after: CursorPart[]) => Promise<Row[]>,
  legacy: () => Promise<Row[]>,
  tuple: (row: Row) => readonly CursorPart[],
  map: (row: Row) => Item,
  defaultLimit = 200,
): Promise<{ items: Item[]; nextCursor: string | null; truncated: boolean }> {
  const after = readProjectionCursor(query.cursor, scope, kinds);
  const limit = Math.max(1, Math.min(200, query.limit ?? defaultLimit));
  const installed = await sql.query<{ available: boolean }>(
    'SELECT to_regprocedure($1) IS NOT NULL AS available',
    [signature],
  );
  if (!installed.rows[0]?.available) {
    if (query.cursor)
      throw new ApiError(
        503,
        'unavailable',
        'Pagination is temporarily unavailable.',
      );
    const rows = await legacy();
    return {
      items: rows.slice(0, limit).map(map),
      nextCursor: null,
      truncated: rows.length > limit || rows.length >= 200,
    };
  }
  const rows = await load(limit + 1, after);
  const visible = rows.slice(0, limit);
  const last = visible.at(-1);
  const nextCursor =
    rows.length > limit && last ? projectionCursor(scope, tuple(last)) : null;
  return { items: visible.map(map), nextCursor, truncated: false };
}
