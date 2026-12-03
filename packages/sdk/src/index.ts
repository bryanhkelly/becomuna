import createClient, { type Middleware } from 'openapi-fetch';
import type { paths } from './generated/schema.js';

export type { paths } from './generated/schema.js';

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

export interface BecomunaErrorBody {
  code: string;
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
  const body = error as Partial<BecomunaErrorBody>;
  if (typeof body.code !== 'string' || typeof body.correlationId !== 'string') {
    return undefined;
  }
  return {
    code: body.code,
    message: typeof body.message === 'string' ? body.message : '',
    correlationId: body.correlationId,
    ...(body.details ? { details: body.details } : {}),
  };
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export async function iterateCollection<T>(
  load: (cursor: string | null) => Promise<Page<T>>,
  options: { maxPages?: number; signal?: AbortSignal } = {},
): Promise<T[]> {
  const maxPages = options.maxPages ?? 20;
  const items: T[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    if (options.signal?.aborted) {
      break;
    }
    const result = await load(cursor);
    items.push(...result.items);
    if (!result.nextCursor) {
      return items;
    }
    cursor = result.nextCursor;
  }
  return items;
}
