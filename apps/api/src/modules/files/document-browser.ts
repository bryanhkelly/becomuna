import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Written by the Render build once its browser has made a PDF, or not. */
export const documentBrowserReport = fileURLToPath(
  new URL('../../document-browser.json', import.meta.url),
);

export type DocumentBrowserState =
  'configured' | 'not_configured' | 'unavailable';

/**
 * Whether the build proved that this server can make PDF files. Only a Render
 * build reports; anywhere else the browser is provisioned by hand.
 */
export function documentBrowserState(
  report = documentBrowserReport,
): DocumentBrowserState {
  try {
    if (!existsSync(report)) return 'not_configured';
    const parsed = JSON.parse(readFileSync(report, 'utf8')) as {
      ready?: unknown;
    };
    return parsed.ready === true ? 'configured' : 'unavailable';
  } catch {
    return 'unavailable';
  }
}

/**
 * Loads the browser driver on first use. Render keeps only the project folder
 * between the build and the running service, so the browser lives inside
 * node_modules there; the driver reads that choice once, as it loads.
 */
export async function loadDocumentBrowser() {
  if (process.env['RENDER'] === 'true') {
    process.env['PLAYWRIGHT_BROWSERS_PATH'] ??= '0';
  }
  return (await import('playwright')).chromium;
}
