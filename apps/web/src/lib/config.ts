function envString(name: string): string {
  const viteEnv = (
    import.meta as ImportMeta & { env?: Record<string, string | undefined> }
  ).env;
  const value: unknown = viteEnv?.[name];
  return typeof value === 'string' ? value.trim() : '';
}

const apiBaseUrl = envString('VITE_API_BASE_URL');

export interface WebConfiguration {
  apiBaseUrl: string;
}

if (!apiBaseUrl) {
  throw new Error('VITE_API_BASE_URL is required.');
}

const parsedApiBaseUrl = new URL(apiBaseUrl);
if (!['http:', 'https:'].includes(parsedApiBaseUrl.protocol)) {
  throw new Error('VITE_API_BASE_URL must be an absolute HTTP(S) URL.');
}

export const webConfiguration: WebConfiguration = {
  apiBaseUrl: parsedApiBaseUrl.toString().replace(/\/$/, ''),
};
