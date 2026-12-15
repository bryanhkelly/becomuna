import { createBecomunaClient } from '@becomuna/sdk';
import { ApiRequestError } from './api-error.js';
export { ApiRequestError } from './api-error.js';
import { webConfiguration } from './config.js';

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

let publicClient: ReturnType<typeof createBecomunaClient> | undefined;
let publicClientBaseUrl = '';

/** Unauthenticated SDK client for pairing-scoped presentation endpoints. */
export function createPublicApi() {
  const baseUrl = webConfiguration.apiBaseUrl.replace(/\/$/, '');
  if (!publicClient || publicClientBaseUrl !== baseUrl) {
    publicClient = createBecomunaClient({ baseUrl });
    publicClientBaseUrl = baseUrl;
  }
  return publicClient;
}

/** Reuse one canonical SDK client for the same context, including legacy callers. */
export function createApi(context: ApiContextValue) {
  const baseUrl = context.baseUrl.replace(/\/$/, '');
  const existing = scopedClients.get(context);
  if (existing?.baseUrl === baseUrl) return existing.client;
  const client = createBecomunaClient({
    baseUrl,
    accessToken: () => context.accessToken || undefined,
  });
  scopedClients.set(context, { baseUrl, client });
  return client;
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

export function unwrap<T>(result: { data?: T; error?: unknown }) {
  if (result.error) {
    throw new ApiRequestError(result.error);
  }
  if (!result.data) {
    throw new ApiRequestError(undefined);
  }
  return result.data;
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
