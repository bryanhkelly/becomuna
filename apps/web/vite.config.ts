import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { parseApiBaseUrl } from './src/lib/api-base-url.js';

/** The headers production sends, so a preview build is tried under them. */
function productionHeaders(): Record<string, string> {
  const file = readFileSync(
    new URL('./public/_headers', import.meta.url),
    'utf8',
  );
  return Object.fromEntries(
    [...file.matchAll(/^ {2}([\w-]+): (.+)$/gm)].map((line) => [
      line[1] ?? '',
      line[2] ?? '',
    ]),
  );
}

export default defineConfig(({ command, mode }) => {
  if (command === 'build') {
    // A production artifact is bound to its API at build time. Refuse to emit
    // one that would fail at startup in the browser.
    parseApiBaseUrl(loadEnv(mode, process.cwd(), 'VITE_')['VITE_API_BASE_URL']);
  }
  return {
    plugins: [react()],
    preview: {
      headers: productionHeaders(),
      // As worker/index.ts does in production.
      proxy: {
        '^/public/websites/[^/]+/(?:pages/[^/]+|media/[^/]+/[^/]+|inquiries)$':
          loadEnv(mode, process.cwd(), 'VITE_')['VITE_API_BASE_URL'] ??
          'http://127.0.0.1:3000',
      },
    },
    build: { manifest: 'bundle-manifest.json' },
  };
});
