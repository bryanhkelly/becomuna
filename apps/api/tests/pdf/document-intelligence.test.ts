import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sha256 } from '../../src/foundation/semantic-identity.js';
import {
  buildDocumentExtraction,
  projectPdfText,
  reconcileDocumentCoverage,
} from '../../src/modules/content-intelligence/document-extraction.js';
import { resolveLocator } from '../../src/modules/content-intelligence/extraction.js';
import {
  assembleLocalKnowledgePackage,
  ingestLocalPdfDocumentKnowledge,
} from '../../src/modules/content-intelligence/knowledge-package.js';
import {
  documentFromPdfText,
  extractPdfDocument,
} from '../../src/modules/content-intelligence/pdf-document-engines.js';
import { extractPdfText } from '../../src/modules/content-intelligence/pdf-extraction.js';
import {
  makeDocumentFixturePdf,
  scanFixturePage,
  textPage,
  type FixturePage,
} from './document-fixture.js';

const now = 1000;
const context = {
  organizationId: 'fixture-org',
  packageId: 'fixture-document-package',
  revision: 1,
  now,
  profile: 'preserve' as const,
};
const grant = (sourceDigest: string, organizationId = 'fixture-org') => ({
  grantId: 'local-' + sourceDigest,
  revision: '1',
  organizationId,
  sourceDigest,
  status: 'active',
  expiresAt: 2000,
  maximumProfile: 'preserve',
  purposes: ['local_production'],
  destinations: [],
});
const scannedLines = [
  { text: 'Quiet time begins with desire.', x: 72, y: 680, size: 28 },
  { text: 'Choose a regular place to pray.', x: 72, y: 620, size: 28 },
];

void test('DI-01: 191-page layout extraction with page provenance and omission rejection', async () => {
  const pages = Array.from({ length: 191 }, (_, index) =>
    textPage('Page ' + (index + 1) + ' teaches an authored lesson statement.'),
  );
  const bytes = makeDocumentFixturePdf(pages);
  const extraction = await extractPdfDocument(bytes);
  assert.equal(extraction.sourceDigest, sha256(bytes));
  assert.equal(extraction.inventory.expectedUnits, 191);
  assert.equal(extraction.inventory.method, 'pdfinfo');
  assert.equal(extraction.units.length, 191);
  assert.match(extraction.engine.version, /pdftotext version/);
  for (const unit of extraction.units) {
    assert.equal(unit.disposition, 'text_extracted');
    assert.equal(unit.width, 612);
    assert.equal(unit.height, 792);
    assert.equal(
      unit.text,
      'Page ' + unit.index + ' teaches an authored lesson statement.',
    );
    const block = unit.blocks[0]!;
    assert.equal(unit.text.slice(block.start, block.end), block.text);
    assert.ok(block.bbox);
    assert.ok(block.bbox.x0 > 0.1 && block.bbox.x0 < 0.13);
    assert.ok(block.bbox.y0 > 0.1 && block.bbox.y1 < 0.15);
  }
  const coverage = reconcileDocumentCoverage(extraction);
  assert.equal(coverage.complete, true);
  assert.equal(coverage.counts.text_extracted, 191);
  const projected = projectPdfText(extraction, coverage);
  for (const section of projected.sections) {
    const page = Number(section.path.split('/')[1]);
    const text = resolveLocator(projected, {
      sourceDigest: projected.sourceDigest,
      extractionDigest: projected.digest,
      ...section,
    });
    assert.equal(text, extraction.units[page - 1]!.text);
  }
  const rebuild = (units: unknown[]) =>
    buildDocumentExtraction(
      {
        sourceDigest: extraction.sourceDigest,
        mediaType: extraction.mediaType,
        byteLength: extraction.byteLength,
        inventory: extraction.inventory,
      },
      extraction.engine,
      units,
      extraction.metrics,
    );
  assert.throws(
    () => rebuild(extraction.units.slice(0, 20)),
    /unit count 20 does not match 191/,
  );
  const renumbered = structuredClone(extraction.units);
  renumbered.splice(20, 1);
  renumbered.push({ ...renumbered.at(-1)!, index: 191 });
  assert.throws(() => rebuild(renumbered), /index/);
  const repeated = await extractPdfDocument(Buffer.from(bytes));
  assert.equal(repeated.digest, extraction.digest);
});

void test('DI-02: scanned and mixed pages are OCR-processed with explicit dispositions', async () => {
  const scanned = await scanFixturePage(scannedLines);
  const pages: FixturePage[] = [
    textPage('Digital page explains the routine.'),
    { kind: 'raster', image: scanned },
    { kind: 'blank' },
  ];
  const bytes = makeDocumentFixturePdf(pages);
  const extraction = await extractPdfDocument(bytes);
  assert.deepEqual(
    extraction.units.map(({ disposition, method }) => [disposition, method]),
    [
      ['text_extracted', 'digital_text'],
      ['ocr_extracted', 'ocr'],
      ['blank', 'none'],
    ],
  );
  assert.match(extraction.engine.version, /tesseract/);
  assert.equal(extraction.metrics.ocrUnits, 1);
  const ocr = extraction.units[1]!;
  assert.equal(ocr.rasterImages, 1);
  const normalized = ocr.text.toLowerCase().replace(/\s+/g, ' ');
  assert.match(normalized, /quiet time begins with desire/);
  assert.match(normalized, /choose a regular place to pray/);
  assert.equal(ocr.ocr?.language, 'eng');
  assert.ok((ocr.ocr?.meanConfidence ?? 0) >= 0.8, 'OCR confidence');
  assert.ok(ocr.blocks.length >= 1);
  assert.ok(ocr.blocks.every(({ confidence }) => confidence !== null));
  const coverage = reconcileDocumentCoverage(extraction);
  assert.equal(coverage.complete, true);
  assert.deepEqual(
    coverage.findings.map(({ unit, code }) => [unit, code]),
    [[3, 'unit_blank']],
  );
  // Without OCR the scanned unit is unreadable and blocks completion.
  const withoutOcr = await extractPdfDocument(bytes, { ocr: 'off' });
  assert.equal(withoutOcr.units[1]!.disposition, 'unreadable');
  assert.deepEqual(withoutOcr.units[1]!.warnings, ['ocr_required']);
  const blocked = reconcileDocumentCoverage(withoutOcr);
  assert.equal(blocked.complete, false);
  assert.deepEqual(blocked.unresolvedRanges, [{ first: 2, last: 2 }]);
  assert.throws(() => projectPdfText(withoutOcr, blocked), /Unresolved/);
  // Bounded processing rejects rather than silently skipping OCR units.
  await assert.rejects(
    extractPdfDocument(bytes, { maxOcrUnits: 0 }),
    /OCR unit bound exceeded/,
  );
  await assert.rejects(
    extractPdfDocument(Buffer.from('https://example.invalid/source.pdf')),
    /Unsupported PDF source/,
  );
  await assert.rejects(
    extractPdfDocument(bytes, { language: 'eng; rm -rf' }),
    /Invalid extraction options/,
  );
});

void test('DI-03: engine substitution leaves the knowledge contract unchanged', async () => {
  const bytes = makeDocumentFixturePdf([
    textPage('Practice is not a graded assessment.'),
    textPage('Learners reflect before formal evaluation.'),
  ]);
  const poppler = await extractPdfText(bytes);
  const legacy = documentFromPdfText(poppler, bytes.length, 'pdftotext');
  const layout = await extractPdfDocument(bytes);
  assert.equal(legacy.sourceDigest, layout.sourceDigest);
  assert.notEqual(legacy.engine.name, layout.engine.name);
  for (const document of [legacy, layout]) {
    const coverage = reconcileDocumentCoverage(document);
    assert.equal(coverage.complete, true);
    const projected = projectPdfText(document, coverage);
    const knowledge = assembleLocalKnowledgePackage(
      context,
      {
        assetId: 'fixture-pdf',
        extraction: projected,
        grant: grant(projected.sourceDigest),
        document: { extraction: document, coverage },
      },
      [],
      [],
    );
    const manifest = knowledge.manifest.sources[0]!;
    assert.equal(manifest.sourceDigest, sha256(bytes));
    assert.equal(manifest.extractionDigest, projected.digest);
    assert.equal(manifest.document?.documentExtractionDigest, document.digest);
    assert.equal(manifest.document?.engine, document.engine.name);
    assert.ok(knowledge.candidate.blocks.length >= 1);
  }
});

void test('DI-04: document knowledge ingestion pins OCR lineage and rejects forged lineage', async () => {
  const scanned = await scanFixturePage(scannedLines);
  const bytes = makeDocumentFixturePdf([
    textPage('Digital page explains the routine.'),
    { kind: 'raster', image: scanned },
    { kind: 'blank' },
  ]);
  const knowledge = await ingestLocalPdfDocumentKnowledge(
    bytes,
    'fixture-mixed-pdf',
    grant(sha256(bytes)),
    context,
    [],
    [],
  );
  const manifest = knowledge.manifest.sources[0]!;
  assert.deepEqual(manifest.document?.unitDispositions, {
    text_extracted: 1,
    ocr_extracted: 1,
    blank: 1,
    unreadable: 0,
    failed: 0,
    omitted: 0,
  });
  assert.equal(knowledge.readyForRelease, false);
  await assert.rejects(
    ingestLocalPdfDocumentKnowledge(
      bytes,
      'fixture-mixed-pdf',
      grant(sha256(bytes), 'other-org'),
      context,
      [],
      [],
    ),
  );
  await assert.rejects(
    ingestLocalPdfDocumentKnowledge(
      bytes,
      'fixture-mixed-pdf',
      grant(sha256(bytes)),
      context,
      [],
      [],
      { extraction: { ocr: 'off' } },
    ),
    /Unresolved document coverage/,
  );
  // A projection cannot be paired with another document's coverage.
  const other = await extractPdfDocument(
    makeDocumentFixturePdf([textPage('A different authored source.')]),
  );
  const otherCoverage = reconcileDocumentCoverage(other);
  const document = await extractPdfDocument(bytes);
  const coverage = reconcileDocumentCoverage(document);
  assert.throws(
    () =>
      assembleLocalKnowledgePackage(
        context,
        {
          assetId: 'fixture-mixed-pdf',
          extraction: projectPdfText(other, otherCoverage),
          grant: grant(other.sourceDigest),
          document: { extraction: document, coverage },
        },
        [],
        [],
      ),
    /Document lineage mismatch/,
  );
});
