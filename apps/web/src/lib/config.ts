import { parseApiBaseUrl } from './api-base-url.js';

function envString(name: string): string | undefined {
  const viteEnv = (
    import.meta as ImportMeta & { env?: Record<string, string | undefined> }
  ).env;
  const value: unknown = viteEnv?.[name];
  return typeof value === 'string' ? value : undefined;
}

export interface WebConfiguration {
  apiBaseUrl: string;
  /** The application's own HTTPS origin. Unset, sites' own domains are off. */
  appOrigin?: string;
}

export const webConfiguration: WebConfiguration = {
  apiBaseUrl: parseApiBaseUrl(envString('VITE_API_BASE_URL')),
  ...(envString('VITE_APP_ORIGIN')
    ? { appOrigin: new URL(envString('VITE_APP_ORIGIN') ?? '').origin }
    : {}),
};
