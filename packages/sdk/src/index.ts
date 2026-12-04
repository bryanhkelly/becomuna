import createClient, { type Middleware } from 'openapi-fetch';
import type { paths } from './generated/schema.js';

export type { paths } from './generated/schema.js';
export * from './calendar.js';
export * from './discovery.js';
export * from './questionnaire.js';
export {
  compactResourceId,
  decodeUuidPathParam,
  encodeUuidForPath,
} from './url-identity.js';
export {
  buildNavigationLink,
  friendlySiteBase,
  validFriendlySlug,
  type FriendlySiteIdentity,
  type NavigationDestination,
  type NavigationLink,
  type SiteDestination,
} from './url-destinations.js';
export { buildShareLink, type ShareLink } from './url-sharing.js';

export interface BecomunaClientOptions {
  baseUrl: string;
  accessToken?: () => string | undefined;
  fetch?: typeof globalThis.fetch;
}

export function createBecomunaClient(
  baseUrlOrOptions: string | BecomunaClientOptions,
) {
  const options: BecomunaClientOptions =
    typeof baseUrlOrOptions === 'string'
      ? { baseUrl: baseUrlOrOptions }
      : baseUrlOrOptions;
  const client = createClient<paths>({
    baseUrl: options.baseUrl,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
  if (options.accessToken) {
    const token = options.accessToken;
    const middleware: Middleware = {
      onRequest({ request }) {
        const value = token();
        if (value) {
          request.headers.set('Authorization', `Bearer ${value}`);
        }
        return request;
      },
    };
    client.use(middleware);
  }
  return client;
}

export const becomunaErrorCodes = [
  'invalid_request',
  'unauthenticated',
  'forbidden',
  'context_required',
  'not_found',
  'conflict',
  'conflict_revision',
  'invalid_precondition',
  'unavailable',
  'rate_limited',
  'internal_error',
] as const;

export type BecomunaErrorCode = (typeof becomunaErrorCodes)[number];

export interface BecomunaErrorBody {
  code: BecomunaErrorCode;
  message: string;
  correlationId: string;
  details?: {
    fields?: Record<string, string[]>;
  };
}

export function becomunaError(error: unknown): BecomunaErrorBody | undefined {
  if (!error || typeof error !== 'object') {
    return undefined;
  }
  const body = error as {
    code?: unknown;
    message?: unknown;
    correlationId?: unknown;
    details?: BecomunaErrorBody['details'];
  };
  if (
    typeof body.code !== 'string' ||
    !becomunaErrorCodes.includes(body.code as BecomunaErrorCode) ||
    typeof body.correlationId !== 'string'
  ) {
    return undefined;
  }
  return {
    code: body.code as BecomunaErrorCode,
    message: typeof body.message === 'string' ? body.message : '',
    correlationId: body.correlationId,
    ...(body.details ? { details: body.details } : {}),
  };
}

export interface CredentialStore {
  accessToken: () => string | undefined;
  replace: (credential: string) => void;
}

export function credentialStore(initial = ''): CredentialStore {
  let credential = initial;
  return {
    accessToken: () => credential || undefined,
    replace(next: string) {
      credential = next;
    },
  };
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface CollectionResult<T> {
  items: T[];
  complete: boolean;
  nextCursor: string | null;
}

export async function iterateCollection<T>(
  load: (cursor: string | null) => Promise<Page<T>>,
  options: { maxPages?: number; signal?: AbortSignal } = {},
): Promise<CollectionResult<T>> {
  const maxPages = options.maxPages ?? 20;
  const items: T[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    if (options.signal?.aborted) {
      return { items, complete: false, nextCursor: cursor };
    }
    const result = await load(cursor);
    items.push(...result.items);
    if (!result.nextCursor) {
      return { items, complete: true, nextCursor: null };
    }
    cursor = result.nextCursor;
  }
  return { items, complete: false, nextCursor: cursor };
}
