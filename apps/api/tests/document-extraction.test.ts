import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sha256 } from '../src/foundation/semantic-identity.js';
import {
  buildDocumentExtraction,
  projectPdfText,
  reconcileDocumentCoverage,
  type ExtractionContext,
} from '../src/modules/content-intelligence/document-extraction.js';
import {
  parsePopplerLayout,
  parseTesseractTsv,
} from '../src/modules/content-intelligence/pdf-document-engines.js';

const box = { x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.2 };
const engine = {
  name: 'fixture-engine',
  version: 'fixture 1',
  profile: 'fixture/v1',
  capabilities: { layout: true, tables: true, figures: true, ocr: true },
};
const metrics = { durationMs: 5, ocrUnits: 0, engineInvocations: 1 };
const context = (expectedUnits: number): ExtractionContext => ({
  sourceDigest: sha256('fixture source'),
  mediaType: 'application/pdf',
  byteLength: 100,
  inventory: { unitKind: 'page', expectedUnits, method: 'fixture' },
});

function textUnit(index: number, text = 'Unit ' + index + ' text.') {
  return {
    index,
    width: 612,
    height: 792,
    disposition: 'text_extracted',
    method: 'digital_text',
    text,
    blocks: [
      {
        id: 'b' + index,
        kind: 'text',
        readingOrder: 0,
        bbox: box,
        start: 0,
        end: text.length,
        text,
        confidence: null,
        headingLevel: null,
      },
    ],
    tables: [],
    figures: [],
    rasterImages: 0,
    ocr: null,
    warnings: [],
  };
}

const build = (units: unknown[], engineInput: unknown = engine) =>
  buildDocumentExtraction(context(units.length), engineInput, units, metrics);

void test('table cells preserve row, column and span relationships', () => {
  const unit = {
    ...textUnit(1),
    tables: [
      {
        id: 't1',
        bbox: box,
        rows: 3,
        cols: 3,
        cells: [
          {
            row: 0,
            col: 0,
            rowSpan: 1,
            colSpan: 3,
            header: true,
            text: 'Plan',
          },
          {
            row: 1,
            col: 0,
            rowSpan: 2,
            colSpan: 1,
            header: true,
            text: 'Week',
          },
          { row: 1, col: 1, rowSpan: 1, colSpan: 1, header: false, text: 'A' },
          { row: 1, col: 2, rowSpan: 1, colSpan: 1, header: false, text: 'B' },
          { row: 2, col: 2, rowSpan: 1, colSpan: 1, header: false, text: 'D' },
          { row: 2, col: 1, rowSpan: 1, colSpan: 1, header: false, text: 'C' },
        ],
      },
    ],
  };
  const extraction = build([unit]);
  const cells = extraction.units[0]!.tables[0]!.cells;
  assert.deepEqual(
    cells.map(({ row, col, text }) => [row, col, text]),
    [
      [0, 0, 'Plan'],
      [1, 0, 'Week'],
      [1, 1, 'A'],
      [1, 2, 'B'],
      [2, 1, 'C'],
      [2, 2, 'D'],
    ],
  );
  const overlapping = structuredClone(unit);
  overlapping.tables[0]!.cells[2]!.col = 0;
  assert.throws(() => build([overlapping]), /overlaps/);
  const uncovered = structuredClone(unit);
  uncovered.tables[0]!.cells.pop();
  assert.throws(() => build([uncovered]), /grid coverage/);
  const overflow = structuredClone(unit);
  overflow.tables[0]!.cells[0]!.colSpan = 4;
  assert.throws(() => build([overflow]), /Malformed extraction/);
});

void test('figures associate only with caption blocks on the same unit', () => {
  const caption = 'Figure 1. Daily routine.';
  const unit = {
    ...textUnit(1, caption),
    blocks: [
      {
        ...textUnit(1, caption).blocks[0]!,
        id: 'cap1',
        kind: 'caption',
      },
    ],
    figures: [
      {
        id: 'f1',
        bbox: box,
        captionBlockId: 'cap1',
        imageDigest: null,
        altText: null,
      },
    ],
  };
  assert.equal(build([unit]).units[0]!.figures[0]!.captionBlockId, 'cap1');
  const dangling = structuredClone(unit);
  dangling.figures[0]!.captionBlockId = 'missing';
  assert.throws(() => build([dangling]), /caption reference/);
  const notCaption = structuredClone(unit);
  notCaption.blocks[0]!.kind = 'text';
  assert.throws(() => build([notCaption]), /caption reference/);
});

void test('incomplete or malformed engine responses are rejected', () => {
  const units = [textUnit(1), textUnit(2), textUnit(3)];
  assert.throws(
    () =>
      buildDocumentExtraction(context(3), engine, units.slice(0, 2), metrics),
    /unit count 2 does not match 3/,
  );
  assert.throws(() => build([textUnit(1), textUnit(3), textUnit(2)]), /index/);
  assert.throws(() => build([textUnit(1), textUnit(1)]), /index/);
  const cases: [string, (unit: ReturnType<typeof textUnit>) => void, RegExp][] =
    [
      ['bbox range', (u) => (u.blocks[0]!.bbox.x1 = 1.2), /x1/],
      ['inverted', (u) => (u.blocks[0]!.bbox.y0 = 0.5), /inverted/],
      ['locator', (u) => (u.blocks[0]!.text = 'forged'), /text locator/],
      ['order', (u) => (u.blocks[0]!.readingOrder = 3), /reading order/],
      ['extra field', (u) => Object.assign(u, { summary: 'x' }), /fields/],
      [
        'empty text',
        (u) => Object.assign(u, { text: '', blocks: [] }),
        /evidence/,
      ],
      [
        'controls',
        (u) => Object.assign(u, { text: 'a\u0000b', blocks: [] }),
        /controls/,
      ],
      [
        'blank with raster',
        (u) =>
          Object.assign(u, {
            disposition: 'blank',
            method: 'none',
            text: '',
            blocks: [],
            rasterImages: 1,
          }),
        /evidence/,
      ],
      [
        'unexplained failure',
        (u) =>
          Object.assign(u, {
            disposition: 'failed',
            method: 'none',
            text: '',
            blocks: [],
          }),
        /missing reason/,
      ],
      [
        'self-declared completeness',
        (u) => Object.assign(u, { disposition: 'complete' }),
        /Malformed extraction/,
      ],
    ];
  for (const [name, mutate, pattern] of cases) {
    const unit = structuredClone(textUnit(1));
    mutate(unit);
    assert.throws(() => build([unit]), pattern, name);
  }
  assert.throws(
    () =>
      build([textUnit(1)], {
        ...engine,
        capabilities: { ...engine.capabilities, layout: false },
      }),
    /undeclared layout/,
  );
});

void test('coverage dispositions every unit and blocks unresolved units', () => {
  const unreadable = {
    ...textUnit(3),
    disposition: 'unreadable',
    method: 'none',
    text: '',
    blocks: [],
    rasterImages: 1,
    warnings: ['ocr_required'],
  };
  const blank = {
    ...textUnit(2),
    disposition: 'blank',
    method: 'none',
    text: '',
    blocks: [],
  };
  const lowOcr = {
    ...textUnit(4),
    disposition: 'ocr_extracted',
    method: 'ocr',
    rasterImages: 1,
    ocr: {
      language: 'eng',
      meanConfidence: 0.42,
      minConfidence: 0.2,
      words: 3,
      lowConfidenceWords: 2,
    },
  };
  const extraction = build([textUnit(1), blank, unreadable, lowOcr]);
  const coverage = reconcileDocumentCoverage(extraction);
  assert.equal(coverage.complete, false);
  assert.deepEqual(coverage.unresolvedRanges, [{ first: 3, last: 4 }]);
  assert.deepEqual(
    coverage.findings.map(({ unit, code, blocking }) => [unit, code, blocking]),
    [
      [2, 'unit_blank', false],
      [3, 'unit_unreadable', true],
      [4, 'ocr_low_confidence', true],
    ],
  );
  assert.throws(() => projectPdfText(extraction, coverage), /Unresolved/);
  const strict = reconcileDocumentCoverage(build([textUnit(1), blank]), {
    acceptBlankUnits: false,
    minOcrConfidence: 0.8,
    requiredCapabilities: [],
  });
  assert.equal(strict.complete, false);
  const tables = reconcileDocumentCoverage(
    build([textUnit(1)], {
      ...engine,
      capabilities: { ...engine.capabilities, tables: false },
    }),
    {
      acceptBlankUnits: true,
      minOcrConfidence: 0.8,
      requiredCapabilities: ['tables'],
    },
  );
  assert.equal(tables.complete, false);
  assert.equal(tables.findings[0]?.code, 'capability_unavailable');
});

void test('identity is reproducible and excludes processing metrics', () => {
  const first = build([textUnit(1), textUnit(2)]);
  const second = buildDocumentExtraction(
    context(2),
    engine,
    [textUnit(1), textUnit(2)].map((unit) =>
      Object.fromEntries(Object.entries(unit).reverse()),
    ),
    { durationMs: 900, ocrUnits: 0, engineInvocations: 7 },
  );
  assert.equal(first.digest, second.digest);
  assert.notEqual(
    build([textUnit(1), textUnit(2, 'Changed.')]).digest,
    first.digest,
  );
  const coverage = reconcileDocumentCoverage(first);
  const projected = projectPdfText(first, coverage);
  assert.equal(projected.sourceDigest, first.sourceDigest);
  assert.deepEqual(
    projected.pages.map(({ text }) => text),
    ['Unit 1 text.', 'Unit 2 text.'],
  );
  const tampered = structuredClone(first);
  tampered.units[0]!.text = 'Tampered.';
  assert.throws(
    () => reconcileDocumentCoverage(tampered),
    /Malformed|mismatch/,
  );
});

void test('Poppler layout parser keeps empty pages and normalizes boxes', () => {
  const xhtml = [
    '<doc>',
    '<page width="612.000000" height="792.000000">',
    '<flow><block xMin="72" yMin="79.2" xMax="306" yMax="99">',
    '<line xMin="72" yMin="79.2" xMax="306" yMax="99">',
    '<word xMin="72" yMin="79.2" xMax="120" yMax="99">Faith</word>',
    '<word xMin="125" yMin="79.2" xMax="160" yMax="99">&amp;</word>',
    '<word xMin="165" yMin="79.2" xMax="306" yMax="99">practice</word>',
    '</line></block></flow>',
    '</page>',
    '<page width="612.000000" height="792.000000">',
    '</page>',
    '</doc>',
  ].join('\n');
  const pages = parsePopplerLayout(xhtml);
  assert.equal(pages.length, 2);
  assert.equal(pages[0]!.text, 'Faith & practice');
  assert.deepEqual(pages[0]!.blocks[0]!.bbox, {
    x0: 0.117647,
    y0: 0.1,
    x1: 0.5,
    y1: 0.125,
  });
  assert.equal(pages[1]!.text, '');
  assert.throws(() => parsePopplerLayout('<page width="x" height="1"></page>'));
});

void test('Tesseract TSV parser reports word confidence and rejects malformed output', () => {
  const header =
    'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext';
  const tsv = [
    header,
    '1\t1\t0\t0\t0\t0\t0\t0\t1000\t2000\t-1\t',
    '2\t1\t1\t0\t0\t0\t100\t200\t400\t50\t-1\t',
    '5\t1\t1\t1\t1\t1\t100\t200\t150\t50\t96.5\tQuiet',
    '5\t1\t1\t1\t1\t2\t260\t200\t240\t50\t91.0\ttime',
    '5\t1\t2\t1\t1\t1\t100\t400\t200\t50\t40.0\tprayer',
  ].join('\n');
  const result = parseTesseractTsv(tsv, 'eng', 2);
  // Tesseract on Windows ends every row with CRLF.
  assert.deepEqual(
    parseTesseractTsv(tsv.replaceAll('\n', '\r\n') + '\r\n', 'eng', 2),
    result,
  );
  assert.equal(result.text, 'Quiet time\n\nprayer');
  assert.equal(result.ocr.words, 3);
  assert.equal(result.ocr.lowConfidenceWords, 1);
  assert.equal(result.ocr.minConfidence, 0.4);
  assert.deepEqual(result.blocks[0]!.bbox, {
    x0: 0.1,
    y0: 0.1,
    x1: 0.5,
    y1: 0.125,
  });
  assert.throws(() => parseTesseractTsv('not tsv', 'eng', 1), /Malformed OCR/);
  assert.throws(
    () =>
      parseTesseractTsv(
        header + '\n5\t1\t1\t1\t1\t1\tx\t0\t1\t1\t90\tw',
        'eng',
        1,
      ),
    /Malformed OCR/,
  );
});
