import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { parseApiBaseUrl } from './src/lib/api-base-url.js';

export default defineConfig(({ command, mode }) => {
  if (command === 'build') {
    // A production artifact is bound to its API at build time. Refuse to emit
    // one that would fail at startup in the browser.
    parseApiBaseUrl(loadEnv(mode, process.cwd(), 'VITE_')['VITE_API_BASE_URL']);
  }
  return {
    plugins: [react()],
    build: { manifest: 'bundle-manifest.json' },
  };
});
