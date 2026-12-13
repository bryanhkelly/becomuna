import { semanticDigest } from '../../foundation/semantic-identity.js';
import {
  buildPdfExtraction,
  buildSectionedExtraction,
  type Extraction,
  type PdfExtraction,
} from './extraction.js';

/** Engine-independent document extraction contract.
 *
 * Engines (Poppler text/layout, Tesseract OCR, future Docling) produce this
 * shape; downstream knowledge contracts consume only this shape or its
 * deterministic projections. Engine output is untrusted: it is structurally
 * validated against an independently established unit inventory before an
 * identity is assigned. Processing metrics are excluded from identity.
 */
export const DOCUMENT_EXTRACTION_SCHEMA = 'document-extraction/v1';

export const DOCX_MEDIA_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export const UNIT_DISPOSITIONS = [
  'text_extracted',
  'ocr_extracted',
  'blank',
  'unreadable',
  'failed',
  'omitted',
] as const;
export type UnitDisposition = (typeof UNIT_DISPOSITIONS)[number];

const BLOCK_KINDS = [
  'text',
  'heading',
  'paragraph',
  'list_item',
  'caption',
  'header',
  'footer',
  'table',
  'figure',
] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

const METHODS = ['digital_text', 'ocr', 'none'] as const;
export type ExtractionMethod = (typeof METHODS)[number];

/** Normalized to the unit: 0..1, origin top-left, x0 <= x1, y0 <= y1. */
export type BoundingBox = { x0: number; y0: number; x1: number; y1: number };

export type LayoutBlock = {
  id: string;
  kind: BlockKind;
  readingOrder: number;
  /** Null only for section units, whose formats store no coordinates. */
  bbox: BoundingBox | null;
  /** UTF-16 offsets into the unit text; text equals that exact slice. */
  start: number;
  end: number;
  text: string;
  confidence: number | null;
  headingLevel: number | null;
};

export type TableCell = {
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
  header: boolean;
  text: string;
};

export type ExtractedTable = {
  /** Equals the identifier of the block holding its linear text, if any. */
  id: string;
  bbox: BoundingBox | null;
  rows: number;
  cols: number;
  cells: TableCell[];
};

export type ExtractedFigure = {
  id: string;
  bbox: BoundingBox | null;
  captionBlockId: string | null;
  imageDigest: string | null;
  /** The author's own description, never a generated one. */
  altText: string | null;
};

export type OcrSummary = {
  language: string;
  meanConfidence: number;
  minConfidence: number;
  words: number;
  lowConfidenceWords: number;
};

export type ExtractedUnit = {
  index: number;
  width: number;
  height: number;
  disposition: UnitDisposition;
  method: ExtractionMethod;
  text: string;
  blocks: LayoutBlock[];
  tables: ExtractedTable[];
  figures: ExtractedFigure[];
  rasterImages: number | null;
  ocr: OcrSummary | null;
  warnings: string[];
};

export type EngineCapabilities = {
  layout: boolean;
  tables: boolean;
  figures: boolean;
  ocr: boolean;
};

export type EngineDescriptor = {
  name: string;
  version: string;
  profile: string;
  capabilities: EngineCapabilities;
};

export type UnitKind = 'page' | 'section';

export type UnitInventory = {
  /** Pages carry coordinates; sections come from formats without pages. */
  unitKind: UnitKind;
  expectedUnits: number;
  /** The tool that independently established the count, never a model. */
  method: string;
};

export type ExtractionMetrics = {
  durationMs: number;
  ocrUnits: number;
  engineInvocations: number;
};

export type DocumentExtraction = {
  schema: typeof DOCUMENT_EXTRACTION_SCHEMA;
  sourceDigest: string;
  mediaType: string;
  byteLength: number;
  engine: EngineDescriptor;
  inventory: UnitInventory;
  units: ExtractedUnit[];
  digest: string;
  metrics: ExtractionMetrics;
};

export const DOCUMENT_LIMITS = {
  maxUnits: 500,
  maxUnitText: 200_000,
  maxDocumentText: 8_000_000,
  maxBlocksPerUnit: 2_000,
  maxTablesPerUnit: 50,
  maxCellsPerTable: 10_000,
  maxFiguresPerUnit: 200,
  maxWarningsPerUnit: 20,
} as const;

function fail(reason: string): never {
  throw new Error('Malformed extraction: ' + reason);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function exactKeys(value: unknown, keys: readonly string[], at: string) {
  if (!isRecord(value)) fail(at + ' is not an object');
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.join(',') !== expected.join(',')) fail(at + ' fields');
  return value;
}

function integer(value: unknown, min: number, max: number, at: string) {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  ) {
    fail(at);
  }
  return value;
}

function finite(value: unknown, min: number, max: number, at: string) {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  ) {
    fail(at);
  }
  return value;
}

function text(value: unknown, max: number, at: string) {
  if (typeof value !== 'string' || value.length > max) fail(at);
  if (value.includes('\u0000') || value.includes('\f')) fail(at + ' controls');
  return value;
}

function identifier(value: unknown, at: string) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_./:-]{1,128}$/.test(value)) {
    fail(at);
  }
  return value;
}

function member<T extends string>(
  value: unknown,
  allowed: readonly T[],
  at: string,
): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) fail(at);
  return value as T;
}

function nullable<T>(value: unknown, parse: (value: unknown) => T): T | null {
  return value === null ? null : parse(value);
}

function bbox(
  value: unknown,
  unitKind: UnitKind,
  at: string,
): BoundingBox | null {
  // Invented coordinates are as wrong as missing ones.
  if ((value === null) !== (unitKind === 'section')) fail(at + ' geometry');
  if (value === null) return null;
  const box = exactKeys(value, ['x0', 'y0', 'x1', 'y1'], at);
  const result = {
    x0: finite(box['x0'], 0, 1, at + '.x0'),
    y0: finite(box['y0'], 0, 1, at + '.y0'),
    x1: finite(box['x1'], 0, 1, at + '.x1'),
    y1: finite(box['y1'], 0, 1, at + '.y1'),
  };
  if (result.x0 > result.x1 || result.y0 > result.y1) fail(at + ' inverted');
  return result;
}

function parseBlock(
  value: unknown,
  unitText: string,
  unitKind: UnitKind,
  at: string,
) {
  const block = exactKeys(
    value,
    [
      'id',
      'kind',
      'readingOrder',
      'bbox',
      'start',
      'end',
      'text',
      'confidence',
      'headingLevel',
    ],
    at,
  );
  const start = integer(block['start'], 0, unitText.length, at + '.start');
  const end = integer(block['end'], start, unitText.length, at + '.end');
  const content = text(block['text'], DOCUMENT_LIMITS.maxUnitText, at);
  if (unitText.slice(start, end) !== content) fail(at + ' text locator');
  const kind = member(block['kind'], BLOCK_KINDS, at + '.kind');
  const headingLevel = nullable(block['headingLevel'], (level) =>
    integer(level, 1, 6, at + '.headingLevel'),
  );
  if ((kind === 'heading') !== (headingLevel !== null)) {
    fail(at + ' heading level');
  }
  return {
    id: identifier(block['id'], at + '.id'),
    kind,
    readingOrder: integer(
      block['readingOrder'],
      0,
      DOCUMENT_LIMITS.maxBlocksPerUnit,
      at + '.readingOrder',
    ),
    bbox: bbox(block['bbox'], unitKind, at + '.bbox'),
    start,
    end,
    text: content,
    confidence: nullable(block['confidence'], (confidence) =>
      finite(confidence, 0, 1, at + '.confidence'),
    ),
    headingLevel,
  };
}

function parseTable(
  value: unknown,
  unitKind: UnitKind,
  at: string,
): ExtractedTable {
  const table = exactKeys(value, ['id', 'bbox', 'rows', 'cols', 'cells'], at);
  const rows = integer(table['rows'], 1, 10_000, at + '.rows');
  const cols = integer(table['cols'], 1, 1_000, at + '.cols');
  const input = table['cells'];
  if (
    !Array.isArray(input) ||
    input.length < 1 ||
    input.length > DOCUMENT_LIMITS.maxCellsPerTable ||
    rows * cols > DOCUMENT_LIMITS.maxCellsPerTable
  ) {
    fail(at + '.cells');
  }
  // Every grid slot is covered by exactly one cell, spans included.
  const occupied = new Uint8Array(rows * cols);
  const cells = input.map((item, index) => {
    const where = at + '.cells[' + index + ']';
    const cell = exactKeys(
      item,
      ['row', 'col', 'rowSpan', 'colSpan', 'header', 'text'],
      where,
    );
    const row = integer(cell['row'], 0, rows - 1, where + '.row');
    const col = integer(cell['col'], 0, cols - 1, where + '.col');
    const rowSpan = integer(cell['rowSpan'], 1, rows - row, where);
    const colSpan = integer(cell['colSpan'], 1, cols - col, where);
    if (typeof cell['header'] !== 'boolean') fail(where + '.header');
    for (let r = row; r < row + rowSpan; r++) {
      for (let c = col; c < col + colSpan; c++) {
        if (occupied[r * cols + c]) fail(where + ' overlaps');
        occupied[r * cols + c] = 1;
      }
    }
    return {
      row,
      col,
      rowSpan,
      colSpan,
      header: cell['header'],
      text: text(cell['text'], 20_000, where + '.text'),
    };
  });
  if (occupied.includes(0)) fail(at + ' grid coverage');
  cells.sort((a, b) => a.row - b.row || a.col - b.col);
  return {
    id: identifier(table['id'], at + '.id'),
    bbox: bbox(table['bbox'], unitKind, at + '.bbox'),
    rows,
    cols,
    cells,
  };
}

function parseFigure(
  value: unknown,
  captions: Set<string>,
  unitKind: UnitKind,
  at: string,
) {
  const figure = exactKeys(
    value,
    ['id', 'bbox', 'captionBlockId', 'imageDigest', 'altText'],
    at,
  );
  const captionBlockId = nullable(figure['captionBlockId'], (id) =>
    identifier(id, at + '.captionBlockId'),
  );
  if (captionBlockId !== null && !captions.has(captionBlockId)) {
    fail(at + ' caption reference');
  }
  return {
    id: identifier(figure['id'], at + '.id'),
    bbox: bbox(figure['bbox'], unitKind, at + '.bbox'),
    captionBlockId,
    imageDigest: nullable(figure['imageDigest'], (digest) => {
      if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) {
        fail(at + '.imageDigest');
      }
      return digest;
    }),
    altText: nullable(figure['altText'], (value) => {
      const description = text(value, 2_000, at + '.altText');
      if (!description.trim()) fail(at + '.altText');
      return description;
    }),
  };
}

function parseOcr(value: unknown, at: string): OcrSummary {
  const ocr = exactKeys(
    value,
    [
      'language',
      'meanConfidence',
      'minConfidence',
      'words',
      'lowConfidenceWords',
    ],
    at,
  );
  const language = ocr['language'];
  if (
    typeof language !== 'string' ||
    !/^[a-z]{3}(?:_[a-z]+)?(?:\+[a-z]{3}(?:_[a-z]+)?){0,4}$/.test(language)
  ) {
    fail(at + '.language');
  }
  const words = integer(ocr['words'], 0, 1_000_000, at + '.words');
  const meanConfidence = finite(ocr['meanConfidence'], 0, 1, at + '.mean');
  const minConfidence = finite(ocr['minConfidence'], 0, 1, at + '.min');
  if (minConfidence > meanConfidence) fail(at + ' confidence order');
  return {
    language,
    meanConfidence,
    minConfidence,
    words,
    lowConfidenceWords: integer(ocr['lowConfidenceWords'], 0, words, at),
  };
}

function parseUnit(
  value: unknown,
  expectedIndex: number,
  capabilities: EngineCapabilities,
  unitKind: UnitKind,
): ExtractedUnit {
  const at = 'units[' + (expectedIndex - 1) + ']';
  const unit = exactKeys(
    value,
    [
      'index',
      'width',
      'height',
      'disposition',
      'method',
      'text',
      'blocks',
      'tables',
      'figures',
      'rasterImages',
      'ocr',
      'warnings',
    ],
    at,
  );
  // Units are positional: renumbering, gaps or duplicates are rejected.
  if (unit['index'] !== expectedIndex) fail(at + ' index');
  const unitText = text(
    unit['text'],
    DOCUMENT_LIMITS.maxUnitText,
    at + '.text',
  );
  const disposition = member(unit['disposition'], UNIT_DISPOSITIONS, at);
  const method = member(unit['method'], METHODS, at + '.method');
  const rasterImages = nullable(unit['rasterImages'], (count) =>
    integer(count, 0, 10_000, at + '.rasterImages'),
  );
  const ocr = nullable(unit['ocr'], (summary) =>
    parseOcr(summary, at + '.ocr'),
  );
  const list = (key: string, max: number) => {
    const items = unit[key];
    if (!Array.isArray(items) || items.length > max) fail(at + '.' + key);
    return items as unknown[];
  };
  const blocks = list('blocks', DOCUMENT_LIMITS.maxBlocksPerUnit).map(
    (block, index) =>
      parseBlock(block, unitText, unitKind, at + '.blocks[' + index + ']'),
  );
  const ids = new Set<string>();
  const order = new Set<number>();
  for (const block of blocks) {
    if (ids.has(block.id)) fail(at + ' duplicate block id');
    ids.add(block.id);
    order.add(block.readingOrder);
  }
  for (let index = 0; index < blocks.length; index++) {
    if (!order.has(index)) fail(at + ' reading order');
  }
  blocks.sort((a, b) => a.readingOrder - b.readingOrder);
  const tables = list('tables', DOCUMENT_LIMITS.maxTablesPerUnit).map(
    (table, index) =>
      parseTable(table, unitKind, at + '.tables[' + index + ']'),
  );
  const captions = new Set(
    blocks.filter(({ kind }) => kind === 'caption').map(({ id }) => id),
  );
  const figures = list('figures', DOCUMENT_LIMITS.maxFiguresPerUnit).map(
    (figure, index) =>
      parseFigure(figure, captions, unitKind, at + '.figures[' + index + ']'),
  );
  const warnings = list('warnings', DOCUMENT_LIMITS.maxWarningsPerUnit).map(
    (warning, index) => identifier(warning, at + '.warnings[' + index + ']'),
  );
  if (blocks.length && !capabilities.layout) fail(at + ' undeclared layout');
  if (tables.length && !capabilities.tables) fail(at + ' undeclared tables');
  if (figures.length && !capabilities.figures) fail(at + ' undeclared figures');
  if (ocr && !capabilities.ocr) fail(at + ' undeclared OCR');
  // Disposition must agree with the evidence actually returned.
  const hasText = unitText.trim().length > 0;
  const consistent =
    disposition === 'text_extracted'
      ? method === 'digital_text' && hasText && !ocr
      : disposition === 'ocr_extracted'
        ? method === 'ocr' && hasText && ocr !== null && ocr.words > 0
        : disposition === 'blank'
          ? method === 'none' && !hasText && rasterImages === 0 && !ocr
          : method === 'none' && !hasText && blocks.length === 0;
  if (!consistent) fail(at + ' disposition evidence');
  if (
    (disposition === 'unreadable' || disposition === 'failed') &&
    warnings.length === 0
  ) {
    fail(at + ' missing reason');
  }
  return {
    index: expectedIndex,
    width: finite(unit['width'], 0, 100_000, at + '.width'),
    height: finite(unit['height'], 0, 100_000, at + '.height'),
    disposition,
    method,
    text: unitText,
    blocks,
    tables,
    figures,
    rasterImages,
    ocr,
    warnings,
  };
}

export type ExtractionContext = {
  sourceDigest: string;
  mediaType: string;
  byteLength: number;
  inventory: UnitInventory;
};

/** Validates untrusted engine output against the independent inventory. */
export function buildDocumentExtraction(
  context: ExtractionContext,
  engineInput: unknown,
  unitsInput: unknown,
  metrics: ExtractionMetrics,
): DocumentExtraction {
  if (!/^[a-f0-9]{64}$/.test(context.sourceDigest)) fail('source digest');
  if (!/^[a-z]+\/[a-z0-9.+-]+$/.test(context.mediaType)) fail('media type');
  integer(context.byteLength, 1, 100 * 1024 * 1024, 'byte length');
  const expectedUnits = integer(
    context.inventory.expectedUnits,
    1,
    DOCUMENT_LIMITS.maxUnits,
    'inventory',
  );
  const unitKind = member(
    context.inventory.unitKind,
    ['page', 'section'] as const,
    'inventory unit kind',
  );
  if (!context.inventory.method) fail('inventory method');
  const engineRecord = exactKeys(
    engineInput,
    ['name', 'version', 'profile', 'capabilities'],
    'engine',
  );
  const capabilityRecord = exactKeys(
    engineRecord['capabilities'],
    ['layout', 'tables', 'figures', 'ocr'],
    'engine.capabilities',
  );
  const capabilities = {
    layout: capabilityRecord['layout'] === true,
    tables: capabilityRecord['tables'] === true,
    figures: capabilityRecord['figures'] === true,
    ocr: capabilityRecord['ocr'] === true,
  };
  const engine = {
    name: identifier(engineRecord['name'], 'engine.name'),
    version: text(engineRecord['version'], 200, 'engine.version'),
    profile: identifier(engineRecord['profile'], 'engine.profile'),
    capabilities,
  };
  if (!engine.version.trim()) fail('engine.version');
  if (!Array.isArray(unitsInput)) fail('units');
  // Completeness is established by the inventory, not by the engine.
  if (unitsInput.length !== expectedUnits) {
    fail(
      'unit count ' + unitsInput.length + ' does not match ' + expectedUnits,
    );
  }
  const units = unitsInput.map((unit, index) =>
    parseUnit(unit, index + 1, capabilities, unitKind),
  );
  const total = units.reduce((sum, unit) => sum + unit.text.length, 0);
  if (total > DOCUMENT_LIMITS.maxDocumentText) fail('document text limit');
  const inventory = {
    unitKind,
    expectedUnits,
    method: context.inventory.method,
  };
  const content = {
    mediaType: context.mediaType,
    byteLength: context.byteLength,
    engine,
    inventory,
    units,
  };
  return {
    schema: DOCUMENT_EXTRACTION_SCHEMA,
    sourceDigest: context.sourceDigest,
    ...content,
    digest: semanticDigest(
      DOCUMENT_EXTRACTION_SCHEMA,
      [context.sourceDigest],
      content,
    ),
    metrics: {
      durationMs: finite(metrics.durationMs, 0, 86_400_000, 'duration'),
      ocrUnits: integer(metrics.ocrUnits, 0, expectedUnits, 'ocr units'),
      engineInvocations: integer(
        metrics.engineInvocations,
        0,
        1_000_000,
        'invocations',
      ),
    },
  };
}

/** Rebuilds identity from content; detects any post-validation mutation. */
export function assertDocumentExtraction(
  extraction: DocumentExtraction,
): DocumentExtraction {
  const rebuilt = buildDocumentExtraction(
    {
      sourceDigest: extraction.sourceDigest,
      mediaType: extraction.mediaType,
      byteLength: extraction.byteLength,
      inventory: extraction.inventory,
    },
    extraction.engine,
    extraction.units,
    extraction.metrics,
  );
  if (rebuilt.digest !== extraction.digest) {
    throw new Error('Document extraction identity mismatch');
  }
  return rebuilt;
}

export type CoveragePolicy = {
  /** Explicitly blank units (no text, no raster content) are acceptable. */
  acceptBlankUnits: boolean;
  /** OCR units below this mean confidence block readiness. */
  minOcrConfidence: number;
  requiredCapabilities: readonly (keyof EngineCapabilities)[];
};

export const DEFAULT_COVERAGE_POLICY: CoveragePolicy = {
  acceptBlankUnits: true,
  minOcrConfidence: 0.8,
  requiredCapabilities: [],
};

export type CoverageFinding = {
  unit: number | null;
  code:
    | 'unit_blank'
    | 'unit_unreadable'
    | 'unit_failed'
    | 'unit_omitted'
    | 'ocr_low_confidence'
    | 'content_not_interpreted'
    | 'capability_unavailable';
  blocking: boolean;
  detail: string;
};

/** Deterministic coverage reconciliation over every inventoried unit.
 * Only this reconciliation, never a model statement, establishes coverage.
 */
export function reconcileDocumentCoverage(
  input: DocumentExtraction,
  policy: CoveragePolicy = DEFAULT_COVERAGE_POLICY,
) {
  const extraction = assertDocumentExtraction(input);
  finite(policy.minOcrConfidence, 0, 1, 'policy confidence');
  const findings: CoverageFinding[] = [];
  for (const capability of policy.requiredCapabilities) {
    if (!extraction.engine.capabilities[capability]) {
      findings.push({
        unit: null,
        code: 'capability_unavailable',
        blocking: true,
        detail: capability,
      });
    }
  }
  const counts = Object.fromEntries(
    UNIT_DISPOSITIONS.map((disposition) => [disposition, 0]),
  ) as Record<UnitDisposition, number>;
  for (const unit of extraction.units) {
    counts[unit.disposition] += 1;
    const detail = unit.warnings.join(',');
    if (unit.disposition === 'blank') {
      findings.push({
        unit: unit.index,
        code: 'unit_blank',
        blocking: !policy.acceptBlankUnits,
        detail,
      });
    } else if (unit.disposition === 'unreadable') {
      findings.push({
        unit: unit.index,
        code: 'unit_unreadable',
        blocking: true,
        detail,
      });
    } else if (unit.disposition === 'failed') {
      findings.push({
        unit: unit.index,
        code: 'unit_failed',
        blocking: true,
        detail,
      });
    } else if (unit.disposition === 'omitted') {
      findings.push({
        unit: unit.index,
        code: 'unit_omitted',
        blocking: true,
        detail,
      });
    } else if (unit.ocr && unit.ocr.meanConfidence < policy.minOcrConfidence) {
      findings.push({
        unit: unit.index,
        code: 'ocr_low_confidence',
        blocking: true,
        detail: unit.ocr.meanConfidence.toFixed(3),
      });
    }
    // Readable text does not imply its images or objects were understood.
    if (unit.text.trim() && detail) {
      findings.push({
        unit: unit.index,
        code: 'content_not_interpreted',
        blocking: false,
        detail,
      });
    }
  }
  const unresolvedRanges: { first: number; last: number }[] = [];
  for (const finding of findings) {
    if (!finding.blocking || finding.unit === null) continue;
    const prior = unresolvedRanges.at(-1);
    if (prior && prior.last + 1 === finding.unit) prior.last = finding.unit;
    else unresolvedRanges.push({ first: finding.unit, last: finding.unit });
  }
  const content = {
    extractionDigest: extraction.digest,
    expectedUnits: extraction.inventory.expectedUnits,
    counts,
    findings,
    unresolvedRanges,
    complete: findings.every(({ blocking }) => !blocking),
    policy: {
      acceptBlankUnits: policy.acceptBlankUnits,
      minOcrConfidence: policy.minOcrConfidence,
      requiredCapabilities: [...policy.requiredCapabilities].sort(),
    },
  };
  return {
    ...content,
    digest: semanticDigest(
      'document-coverage/v1',
      [extraction.digest],
      content,
    ),
  };
}

export type DocumentCoverage = ReturnType<typeof reconcileDocumentCoverage>;

/** Projects a complete document extraction onto the existing page-text
 * contract so downstream knowledge contracts are unchanged by engine choice.
 */
export function projectPdfText(
  input: DocumentExtraction,
  coverage: DocumentCoverage,
): PdfExtraction {
  const extraction = assertDocumentExtraction(input);
  if (
    coverage.extractionDigest !== extraction.digest ||
    !coverage.complete ||
    extraction.mediaType !== 'application/pdf'
  ) {
    throw new Error('Unresolved document coverage');
  }
  return buildPdfExtraction(
    extraction.sourceDigest,
    extraction.inventory.expectedUnits,
    extraction.units.map((unit) => ({
      page: unit.index,
      text: unit.text,
      rasterImages: unit.rasterImages ?? 0,
    })),
  );
}

/** Projects a complete extraction of any supported source onto the matching
 * text contract. Knowledge contracts depend on this, not on an engine. */
export function projectDocumentText(
  input: DocumentExtraction,
  coverage: DocumentCoverage,
): Extraction {
  if (input.inventory.unitKind === 'page') {
    return projectPdfText(input, coverage);
  }
  const extraction = assertDocumentExtraction(input);
  if (
    coverage.extractionDigest !== extraction.digest ||
    !coverage.complete ||
    extraction.mediaType !== DOCX_MEDIA_TYPE
  ) {
    throw new Error('Unresolved document coverage');
  }
  return buildSectionedExtraction(
    extraction.sourceDigest,
    extraction.mediaType,
    extraction.units.map((unit) => unit.text),
  );
}
