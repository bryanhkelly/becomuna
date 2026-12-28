import { createBecomunaClient } from '@becomuna/sdk';
import { unwrap } from './api-error.js';
export { ApiRequestError, unwrap } from './api-error.js';
import { webConfiguration } from './config.js';
import { observeSessionResponse } from './session-ended.js';

export interface ApiContextValue {
  baseUrl: string;
  accessToken: string;
  organizationId: string;
  operationId: string;
}

export const defaultApiContext: ApiContextValue = {
  baseUrl: webConfiguration.apiBaseUrl,
  accessToken: '',
  organizationId: '',
  operationId: '',
};

const scopedClients = new WeakMap<
  ApiContextValue,
  { baseUrl: string; client: ReturnType<typeof createBecomunaClient> }
>();

/** Reuse one canonical SDK client for the same context, including legacy callers. */
export function createApi(context: ApiContextValue) {
  const baseUrl = context.baseUrl.replace(/\/$/, '');
  const existing = scopedClients.get(context);
  if (existing?.baseUrl === baseUrl) return existing.client;
  const client = createBecomunaClient({
    baseUrl,
    accessToken: () => context.accessToken || undefined,
    // Lets the session provider notice a session that ended on the server.
    onResponse: observeSessionResponse,
  });
  scopedClients.set(context, { baseUrl, client });
  return client;
}

let publicClient:
  | { baseUrl: string; client: ReturnType<typeof createBecomunaClient> }
  | undefined;

/** Shared client without a bearer token, for public operations that carry their own purpose token. */
export function publicApi() {
  const baseUrl = webConfiguration.apiBaseUrl.replace(/\/$/, '');
  if (publicClient?.baseUrl !== baseUrl) {
    publicClient = { baseUrl, client: createBecomunaClient({ baseUrl }) };
  }
  return publicClient.client;
}

export function apiHeaders(context: ApiContextValue) {
  return {
    ...(context.organizationId
      ? { 'x-becomuna-organization': context.organizationId }
      : {}),
    ...(context.operationId
      ? { 'x-becomuna-operation': context.operationId }
      : {}),
  };
}

/** Unwrap a read whose absence is a valid state: 404 yields null. */
export function unwrapOptional<T>(result: {
  data?: T;
  error?: unknown;
  response: Response;
}): T | null {
  if (result.response.status === 404) return null;
  return unwrap(result);
}

export function requestId() {
  return crypto.randomUUID();
}

const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Sends a file's bytes straight to private storage through a signed PUT the
 * API issued. A retry after a successful PUT may answer 412; only the API's
 * verification of the stored bytes establishes that they are right.
 */
export async function putToStorage(
  target: { url: string; headers: Record<string, string> },
  file: Blob,
  signal?: AbortSignal,
): Promise<void> {
  const url = new URL(target.url);
  if (url.protocol !== 'https:' && !loopback.has(url.hostname)) {
    throw new Error('Private upload target unavailable.');
  }
  const timeout = AbortSignal.timeout(5 * 60_000);
  const response = await fetch(url.toString(), {
    method: 'PUT',
    headers: target.headers,
    body: file,
    credentials: 'omit',
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok && response.status !== 412) {
    throw new Error('The file upload was not accepted. Retry the same file.');
  }
}
