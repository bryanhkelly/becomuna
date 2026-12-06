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
}

export const webConfiguration: WebConfiguration = {
  apiBaseUrl: parseApiBaseUrl(envString('VITE_API_BASE_URL')),
};
