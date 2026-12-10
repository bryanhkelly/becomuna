import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { sha256 } from '../../foundation/semantic-identity.js';
import { buildPdfExtraction, type PdfExtraction } from './extraction.js';

const execute = promisify(execFile);
const options = {
  encoding: 'utf8' as const,
  timeout: 60_000,
  maxBuffer: 32 * 1024 * 1024,
  env: { ...process.env, LC_ALL: 'C' },
};

/** Local Poppler parser. Call only with rights-cleared source bytes.
 * Text and raster inventory are deterministic; visual/OCR review is separate.
 * Production execution additionally requires an approved parser sandbox.
 */
export async function extractPdfText(
  bytes: Uint8Array,
): Promise<PdfExtraction> {
  if (
    bytes.length < 8 ||
    bytes.length > 100 * 1024 * 1024 ||
    Buffer.from(bytes.subarray(0, 5)).toString('ascii') !== '%PDF-'
  ) {
    throw new Error('Unsupported PDF source');
  }
  const source = Buffer.from(bytes);
  const directory = await mkdtemp(join(tmpdir(), 'becomuna-pdf-'));
  try {
    const path = join(directory, 'source.pdf');
    await writeFile(path, source, { mode: 0o600, flag: 'wx' });
    const info = await execute('pdfinfo', [path], options);
    const count = /^Pages:\s+(\d+)\s*$/m.exec(info.stdout);
    const expectedPages = Number(count?.[1]);
    if (
      info.stderr.trim() ||
      !Number.isSafeInteger(expectedPages) ||
      expectedPages < 1 ||
      expectedPages > 500 ||
      /^Encrypted:\s+yes/m.test(info.stdout)
    ) {
      throw new Error('PDF inventory unavailable');
    }
    const text = await execute(
      'pdftotext',
      ['-layout', '-enc', 'UTF-8', '-eol', 'unix', path, '-'],
      options,
    );
    const pages = text.stdout.split('\f');
    if (pages.at(-1) === '') pages.pop();
    if (text.stderr.trim() || pages.length !== expectedPages) {
      throw new Error('PDF page coverage mismatch');
    }
    const images = await execute('pdfimages', ['-list', path], options);
    if (images.stderr.trim())
      throw new Error('PDF image inventory unavailable');
    const counts = new Map<number, number>();
    for (const line of images.stdout.split('\n').slice(2)) {
      if (!line.trim()) continue;
      const match = /^\s*(\d+)\s+\d+\s+/.exec(line);
      const page = Number(match?.[1]);
      if (!Number.isSafeInteger(page) || page < 1 || page > expectedPages) {
        throw new Error('PDF image inventory mismatch');
      }
      counts.set(page, (counts.get(page) ?? 0) + 1);
    }
    return buildPdfExtraction(
      sha256(source),
      expectedPages,
      pages.map((text, index) => ({
        page: index + 1,
        text,
        rasterImages: counts.get(index + 1) ?? 0,
      })),
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
