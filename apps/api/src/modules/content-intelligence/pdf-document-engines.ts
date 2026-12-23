import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { sha256 } from '../../foundation/semantic-identity.js';
import {
  buildDocumentExtraction,
  type BoundingBox,
  type DocumentExtraction,
  type ExtractedUnit,
  type LayoutBlock,
} from './document-extraction.js';
import type { PdfExtraction } from './extraction.js';

const execute = promisify(execFile);
const toolOptions = (timeout: number) => ({
  encoding: 'utf8' as const,
  timeout,
  maxBuffer: 64 * 1024 * 1024,
  env: { ...process.env, LC_ALL: 'C', OMP_THREAD_LIMIT: '1' },
});

export type PdfDocumentOptions = {
  /** 'auto' runs OCR only on units with raster content and no digital text. */
  ocr: 'auto' | 'off';
  /** Tesseract language codes, e.g. 'eng' or 'eng+fra'. */
  language: string;
  /** Hard bound; exceeding it rejects the request instead of truncating. */
  maxOcrUnits: number;
  ocrDpi: number;
  ocrTimeoutMs: number;
};

export const DEFAULT_PDF_DOCUMENT_OPTIONS: PdfDocumentOptions = {
  ocr: 'auto',
  language: 'eng',
  maxOcrUnits: 200,
  ocrDpi: 300,
  ocrTimeoutMs: 120_000,
};

const LOW_CONFIDENCE_WORD = 0.6;

function round(value: number) {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function normalizedBox(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  height: number,
): BoundingBox {
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  return {
    x0: round(clamp(x0 / width)),
    y0: round(clamp(y0 / height)),
    x1: round(clamp(x1 / width)),
    y1: round(clamp(y1 / height)),
  };
}

function attributes(tag: string) {
  const result = new Map<string, string>();
  for (const match of tag.matchAll(/([A-Za-z]+)="([^"]*)"/g)) {
    result.set(match[1]!, match[2]!);
  }
  return result;
}

function numberAttribute(values: Map<string, string>, key: string) {
  const value = Number(values.get(key));
  if (!Number.isFinite(value)) throw new Error('Malformed layout output');
  return value;
}

function decodeXml(value: string) {
  return value.replace(
    /&(?:#(\d+)|#x([0-9a-fA-F]+)|(amp|lt|gt|quot|apos));/g,
    (_, decimal: string, hex: string, name: string) => {
      if (decimal) return String.fromCodePoint(Number(decimal));
      if (hex) return String.fromCodePoint(parseInt(hex, 16));
      return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[
        name as 'amp'
      ];
    },
  );
}

function stripControls(value: string) {
  return value
    .replaceAll(String.fromCharCode(0), '')
    .replaceAll(String.fromCharCode(12), '')
    .replaceAll(String.fromCharCode(13), '');
}

type ParsedBlock = {
  box: BoundingBox;
  text: string;
  confidence: number | null;
};

function composeUnitText(blocks: readonly ParsedBlock[], prefix: string) {
  let text = '';
  const layout: LayoutBlock[] = [];
  for (const [index, block] of blocks.entries()) {
    if (!block.text.trim()) continue;
    if (text) text += '\n\n';
    const start = text.length;
    text += block.text;
    layout.push({
      id: prefix + '-b' + (layout.length + 1),
      kind: 'text',
      readingOrder: layout.length,
      bbox: block.box,
      start,
      end: text.length,
      text: block.text,
      confidence: block.confidence,
      headingLevel: null,
    });
    void index;
  }
  return { text, layout };
}

/** Parses Poppler `pdftotext -bbox-layout` XHTML. Every <page> element is a
 * unit, including empty pages; block order is Poppler's reading order.
 */
export function parsePopplerLayout(xhtml: string) {
  const pages: {
    width: number;
    height: number;
    text: string;
    blocks: LayoutBlock[];
  }[] = [];
  const pagePattern = /<page\b([^>]*)>([\s\S]*?)<\/page>|<page\b([^>]*)\/>/g;
  for (const page of xhtml.matchAll(pagePattern)) {
    const values = attributes(page[1] ?? page[3] ?? '');
    const width = numberAttribute(values, 'width');
    const height = numberAttribute(values, 'height');
    if (width <= 0 || height <= 0) throw new Error('Malformed layout output');
    const blocks: ParsedBlock[] = [];
    for (const block of (page[2] ?? '').matchAll(
      /<block\b([^>]*)>([\s\S]*?)<\/block>/g,
    )) {
      const box = attributes(block[1]!);
      const lines: string[] = [];
      for (const line of block[2]!.matchAll(
        /<line\b[^>]*>([\s\S]*?)<\/line>/g,
      )) {
        const words = [...line[1]!.matchAll(/<word\b[^>]*>([^<]*)<\/word>/g)]
          .map((word) => stripControls(decodeXml(word[1]!)))
          .filter((word) => word.length > 0);
        if (words.length) lines.push(words.join(' '));
      }
      blocks.push({
        box: normalizedBox(
          numberAttribute(box, 'xMin'),
          numberAttribute(box, 'yMin'),
          numberAttribute(box, 'xMax'),
          numberAttribute(box, 'yMax'),
          width,
          height,
        ),
        text: lines.join('\n'),
        confidence: null,
      });
    }
    const unit = pages.length + 1;
    const { text, layout } = composeUnitText(blocks, 'p' + unit);
    pages.push({ width, height, text, blocks: layout });
  }
  return pages;
}

/** Parses Tesseract TSV output into reading-ordered blocks with word
 * confidence. Coordinates are normalized to the rendered image.
 */
export function parseTesseractTsv(tsv: string, language: string, unit: number) {
  const rows = tsv.split(/\r?\n/).filter((row) => row.trim());
  const header = rows.shift()?.split('\t');
  if (
    header?.join(',') !==
    'level,page_num,block_num,par_num,line_num,word_num,left,top,width,height,conf,text'
  ) {
    throw new Error('Malformed OCR output');
  }
  let width = 0;
  let height = 0;
  const blocks = new Map<
    number,
    {
      lines: Map<string, string[]>;
      box: [number, number, number, number];
      confidences: number[];
    }
  >();
  const confidences: number[] = [];
  for (const row of rows) {
    const cells = row.split('\t');
    if (cells.length !== 12) throw new Error('Malformed OCR output');
    const [level, , block, paragraph, line, , left, top, w, h, conf] = cells
      .slice(0, 11)
      .map(Number);
    if (
      [level, block, left, top, w, h, conf].some((n) => !Number.isFinite(n!))
    ) {
      throw new Error('Malformed OCR output');
    }
    if (level === 1) {
      width = w!;
      height = h!;
      continue;
    }
    const word = stripControls(cells[11] ?? '').trim();
    if (level !== 5 || conf! < 0 || !word) continue;
    const confidence = Math.min(1, conf! / 100);
    confidences.push(confidence);
    const entry = blocks.get(block!) ?? {
      lines: new Map<string, string[]>(),
      box: [left!, top!, left! + w!, top! + h!],
      confidences: [],
    };
    entry.box = [
      Math.min(entry.box[0], left!),
      Math.min(entry.box[1], top!),
      Math.max(entry.box[2], left! + w!),
      Math.max(entry.box[3], top! + h!),
    ];
    entry.confidences.push(confidence);
    const key = paragraph + ':' + line;
    entry.lines.set(key, [...(entry.lines.get(key) ?? []), word]);
    blocks.set(block!, entry);
  }
  if (width <= 0 || height <= 0) throw new Error('Malformed OCR output');
  const parsed = [...blocks.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, entry]) => ({
      box: normalizedBox(...entry.box, width, height),
      text: [...entry.lines.values()]
        .map((words) => words.join(' '))
        .join('\n'),
      confidence: round(
        entry.confidences.reduce((sum, value) => sum + value, 0) /
          entry.confidences.length,
      ),
    }));
  const { text, layout } = composeUnitText(parsed, 'p' + unit + '-ocr');
  const mean = confidences.length
    ? confidences.reduce((sum, value) => sum + value, 0) / confidences.length
    : 0;
  return {
    text,
    blocks: layout,
    ocr: {
      language,
      meanConfidence: round(mean),
      minConfidence: round(confidences.length ? Math.min(...confidences) : 0),
      words: confidences.length,
      lowConfidenceWords: confidences.filter((c) => c < LOW_CONFIDENCE_WORD)
        .length,
    },
  };
}

async function toolVersion(tool: string, args: string[]) {
  try {
    const result = await execute(tool, args, toolOptions(10_000));
    return (result.stdout + result.stderr).split('\n')[0]!.trim();
  } catch (error) {
    const output = error as { stdout?: string; stderr?: string };
    const line = ((output.stdout ?? '') + (output.stderr ?? ''))
      .split('\n')[0]!
      .trim();
    if (line) return line;
    throw new Error('Extraction engine unavailable');
  }
}

function validateOptions(options: PdfDocumentOptions) {
  if (
    !['auto', 'off'].includes(options.ocr) ||
    !/^[a-z]{3}(?:_[a-z]+)?(?:\+[a-z]{3}(?:_[a-z]+)?){0,4}$/.test(
      options.language,
    ) ||
    !Number.isSafeInteger(options.maxOcrUnits) ||
    options.maxOcrUnits < 0 ||
    options.maxOcrUnits > 500 ||
    !Number.isSafeInteger(options.ocrDpi) ||
    options.ocrDpi < 72 ||
    options.ocrDpi > 600 ||
    !Number.isSafeInteger(options.ocrTimeoutMs) ||
    options.ocrTimeoutMs < 1_000 ||
    options.ocrTimeoutMs > 600_000
  ) {
    throw new Error('Invalid extraction options');
  }
}

/** Layout-aware PDF extraction with explicit OCR of raster-only units.
 *
 * Accepts bytes only (never a URL or callback): source access and
 * authorization belong to canonical Files before this boundary. The page
 * inventory comes from pdfinfo; layout output must contain exactly that
 * many pages or the extraction fails. Production execution additionally
 * requires an approved parser sandbox.
 */
export async function extractPdfDocument(
  bytes: Uint8Array,
  input: Partial<PdfDocumentOptions> = {},
): Promise<DocumentExtraction> {
  const options = { ...DEFAULT_PDF_DOCUMENT_OPTIONS, ...input };
  validateOptions(options);
  if (
    bytes.length < 8 ||
    bytes.length > 100 * 1024 * 1024 ||
    Buffer.from(bytes.subarray(0, 5)).toString('ascii') !== '%PDF-'
  ) {
    throw new Error('Unsupported PDF source');
  }
  const started = performance.now();
  let invocations = 0;
  const run = async (tool: string, args: string[], timeout = 60_000) => {
    invocations++;
    const result = await execute(tool, args, toolOptions(timeout));
    if (result.stderr.trim()) throw new Error(tool + ' reported an error');
    return result.stdout;
  };
  const source = Buffer.from(bytes);
  const directory = await mkdtemp(join(tmpdir(), 'becomuna-doc-'));
  try {
    const path = join(directory, 'source.pdf');
    await writeFile(path, source, { mode: 0o600, flag: 'wx' });
    const info = await run('pdfinfo', [path]);
    const expectedUnits = Number(/^Pages:\s+(\d+)\s*$/m.exec(info)?.[1]);
    if (
      !Number.isSafeInteger(expectedUnits) ||
      expectedUnits < 1 ||
      expectedUnits > 500 ||
      /^Encrypted:\s+yes/m.test(info)
    ) {
      throw new Error('PDF inventory unavailable');
    }
    const layout = parsePopplerLayout(
      await run('pdftotext', ['-bbox-layout', '-enc', 'UTF-8', path, '-']),
    );
    if (layout.length !== expectedUnits) {
      throw new Error('PDF page coverage mismatch');
    }
    const rasters = new Map<number, number>();
    for (const line of (await run('pdfimages', ['-list', path]))
      .split('\n')
      .slice(2)) {
      if (!line.trim()) continue;
      const page = Number(/^\s*(\d+)\s+\d+\s+/.exec(line)?.[1]);
      if (!Number.isSafeInteger(page) || page < 1 || page > expectedUnits) {
        throw new Error('PDF image inventory mismatch');
      }
      rasters.set(page, (rasters.get(page) ?? 0) + 1);
    }
    const needsOcr = layout
      .map((page, index) => ({ page, unit: index + 1 }))
      .filter(({ page, unit }) => !page.text.trim() && rasters.has(unit));
    const ocrEnabled = options.ocr === 'auto';
    if (ocrEnabled && needsOcr.length > options.maxOcrUnits) {
      throw new Error('OCR unit bound exceeded');
    }
    const versions = [await toolVersion('pdftotext', ['-v'])];
    if (ocrEnabled && needsOcr.length) {
      versions.push(await toolVersion('tesseract', ['--version']));
    }
    const units: ExtractedUnit[] = [];
    let ocrUnits = 0;
    for (const [index, page] of layout.entries()) {
      const unit = index + 1;
      const rasterImages = rasters.get(unit) ?? 0;
      const base = {
        index: unit,
        width: round(page.width),
        height: round(page.height),
        tables: [],
        figures: [],
        rasterImages,
      };
      if (page.text.trim()) {
        units.push({
          ...base,
          disposition: 'text_extracted',
          method: 'digital_text',
          text: page.text,
          blocks: page.blocks,
          ocr: null,
          // Raster content on a text page is inventoried, not interpreted.
          warnings: rasterImages ? ['raster_content_not_interpreted'] : [],
        });
        continue;
      }
      const empty = {
        ...base,
        method: 'none' as const,
        text: '',
        blocks: [],
        ocr: null,
      };
      if (!rasterImages) {
        units.push({ ...empty, disposition: 'blank', warnings: [] });
        continue;
      }
      if (!ocrEnabled) {
        units.push({
          ...empty,
          disposition: 'unreadable',
          warnings: ['ocr_required'],
        });
        continue;
      }
      ocrUnits++;
      try {
        const image = join(directory, 'unit-' + unit);
        await run('pdftoppm', [
          '-r',
          String(options.ocrDpi),
          '-gray',
          '-png',
          '-singlefile',
          '-f',
          String(unit),
          '-l',
          String(unit),
          path,
          image,
        ]);
        invocations++;
        const tsv = await execute(
          'tesseract',
          [
            image + '.png',
            'stdout',
            '-l',
            options.language,
            '--psm',
            '3',
            'tsv',
          ],
          toolOptions(options.ocrTimeoutMs),
        );
        await rm(image + '.png', { force: true });
        const result = parseTesseractTsv(tsv.stdout, options.language, unit);
        if (result.text.trim() && result.ocr.words > 0) {
          units.push({
            ...base,
            disposition: 'ocr_extracted',
            method: 'ocr',
            text: result.text,
            blocks: result.blocks,
            ocr: result.ocr,
            warnings: [],
          });
        } else {
          units.push({
            ...empty,
            disposition: 'unreadable',
            warnings: ['ocr_no_text'],
          });
        }
      } catch {
        units.push({
          ...empty,
          disposition: 'failed',
          warnings: ['ocr_engine_failed'],
        });
      }
    }
    return buildDocumentExtraction(
      {
        sourceDigest: sha256(source),
        mediaType: 'application/pdf',
        byteLength: source.length,
        inventory: { unitKind: 'page', expectedUnits, method: 'pdfinfo' },
      },
      {
        name: ocrEnabled ? 'poppler-layout-tesseract' : 'poppler-layout',
        version: versions.join('; '),
        profile: 'pdf-layout-ocr/v1',
        capabilities: {
          layout: true,
          tables: false,
          figures: false,
          ocr: ocrEnabled,
        },
      },
      units,
      {
        durationMs: Math.round(performance.now() - started),
        ocrUnits,
        engineInvocations: invocations,
      },
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** Expresses the existing verified Poppler page-text extraction in the
 * canonical contract. Textless units with raster content are unreadable
 * (OCR was not attempted); textless units without raster content are blank.
 */
export function documentFromPdfText(
  extraction: PdfExtraction,
  byteLength: number,
  version: string,
): DocumentExtraction {
  return buildDocumentExtraction(
    {
      sourceDigest: extraction.sourceDigest,
      mediaType: 'application/pdf',
      byteLength,
      inventory: {
        unitKind: 'page',
        expectedUnits: extraction.expectedPages,
        method: 'pdfinfo',
      },
    },
    {
      name: 'poppler-pdftotext',
      version,
      profile: 'pdf-text/v1',
      capabilities: {
        layout: false,
        tables: false,
        figures: false,
        ocr: false,
      },
    },
    extraction.pages.map((page) => {
      const hasText = page.text.trim().length > 0;
      return {
        index: page.page,
        width: 0,
        height: 0,
        disposition: hasText
          ? 'text_extracted'
          : page.rasterImages
            ? 'unreadable'
            : 'blank',
        method: hasText ? 'digital_text' : 'none',
        text: hasText ? page.text : '',
        blocks: [],
        tables: [],
        figures: [],
        rasterImages: page.rasterImages,
        ocr: null,
        warnings: !hasText && page.rasterImages ? ['ocr_required'] : [],
      };
    }),
    { durationMs: 0, ocrUnits: 0, engineInvocations: 0 },
  );
}
