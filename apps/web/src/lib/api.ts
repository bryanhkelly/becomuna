import { createBecomunaClient } from '@becomuna/sdk';
import { ApiRequestError } from './api-error.js';
export { ApiRequestError } from './api-error.js';
import { webConfiguration } from './config.js';

export interface ApiContextValue {
  baseUrl: string;
  accessToken: string;
  organizationId: string;
  operationId: string;
  siteId: string;
}

export const defaultApiContext: ApiContextValue = {
  baseUrl: webConfiguration.apiBaseUrl,
  accessToken: '',
  organizationId: '',
  operationId: '',
  siteId: '',
};

export function createApi(context: ApiContextValue) {
  return createBecomunaClient({
    baseUrl: context.baseUrl.replace(/\/$/, ''),
    accessToken: () => context.accessToken || undefined,
  });
}

export function apiHeaders(context: ApiContextValue) {
  return {
    ...(context.organizationId
      ? { 'x-becomuna-organization': context.organizationId }
      : {}),
    ...(context.operationId
      ? { 'x-becomuna-operation': context.operationId }
      : {}),
    ...(context.siteId ? { 'x-becomuna-site': context.siteId } : {}),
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
