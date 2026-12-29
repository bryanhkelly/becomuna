import { spawnSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  documentBrowserReport,
  loadDocumentBrowser,
} from './modules/files/document-browser.js';
import { createPdfDocumentRenderer } from './modules/files/pdf-renderer.js';

/**
 * Runs after the API build. On Render it installs the pinned browser and makes
 * one PDF with it. A failure is reported, never fatal: only files need it.
 */
export async function installDocumentBrowser(): Promise<boolean> {
  rmSync(documentBrowserReport, { force: true });
  if (process.env['RENDER'] !== 'true') return false;
  let ready = false;
  try {
    await loadDocumentBrowser();
    const cli = path.join(
      path.dirname(
        createRequire(import.meta.url).resolve('playwright/package.json'),
      ),
      'cli.js',
    );
    // The PDF below decides: a helper that did not download may not matter.
    spawnSync(process.execPath, [cli, 'install', '--only-shell', 'chromium'], {
      stdio: 'inherit',
      timeout: 240_000,
    });
    await createPdfDocumentRenderer().render({
      title: 'Build check',
      issuer: 'Becomuna',
      accentColor: '#1f4e79',
      sections: [{ heading: 'Check', paragraphs: ['PDF files work.'] }],
    });
    ready = true;
    process.stdout.write('Document browser: PDF files work.\n');
  } catch (error) {
    process.stderr.write(
      `Document browser: PDF files will not work. ${error instanceof Error ? error.message : String(error)}\n`,
    );
  }
  writeFileSync(documentBrowserReport, JSON.stringify({ ready }) + '\n');
  return ready;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await installDocumentBrowser();
}
