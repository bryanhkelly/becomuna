import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sha256 } from '../src/foundation/semantic-identity.js';
import {
  buildDocumentExtraction,
  projectDocumentText,
  projectPdfText,
  reconcileDocumentCoverage,
} from '../src/modules/content-intelligence/document-extraction.js';
import { extractDocxDocument } from '../src/modules/content-intelligence/docx-document-engine.js';
import {
  assembleLocalKnowledgePackage,
  ingestLocalDocxDocumentKnowledge,
  prepareLocalDocxSource,
} from '../src/modules/content-intelligence/knowledge-package.js';
import {
  image,
  makeDocx,
  makeZip,
  NEW_PAGE,
  p,
  run,
  tbl,
  tc,
  tr,
  type ZipEntry,
} from './docx-fixture.js';

/* Invented trainer-series look-alikes: overlapping workbook and guide, figures
 * with captions, rating grids and blank plan tables. */

const PICTURE = Buffer.from('fixture picture bytes');
const pictureParts: ZipEntry[] = [
  // Real packages contain explicit directory entries.
  { name: 'word/media/', data: '' },
  { name: 'word/media/image1.png', data: PICTURE },
];
const pictureRelationship =
  '<Relationship Id="rId9" Type="image" Target="media/image1.png"/>';

function workbook() {
  return makeDocx(
    [
      p('Garden Series', 'Titre'),
      p('A short course for new gardeners.'),
      p('SECTION 1', '', NEW_PAGE),
      p('Reading the Soil', 'Titre1'),
      p('Healthy soil holds water and air.'),
      p(image('rId9', 'Three soil layers')),
      p('Figure 1. Three layers of soil.'),
      tbl([
        tr([tc('Layer'), tc('What it holds')], '<w:tblHeader/>'),
        tr([tc('Topsoil'), tc('Roots\nWorms')]),
        tr([tc('Subsoil'), tc('Minerals')]),
      ]),
      p('SECTION 2', '', NEW_PAGE),
      p('STEP', ''),
      p('Where Am I Today?', 'Eyebrow1'),
      p('This is a reflection, not a score.'),
      tbl([
        tr([tc('Statement'), tc('1'), tc('2')], '<w:tblHeader/>'),
        tr([tc('I water on a schedule.'), tc('○'), tc('○')]),
      ]),
      p('Keep a notebook.', 'Liste'),
      tbl([tr([tc('My plan'), tc('')]), tr([tc(''), tc('')])]),
    ].join(''),
    { parts: pictureParts, relationships: pictureRelationship },
  );
}

const extract = (body: string, options?: Parameters<typeof makeDocx>[1]) =>
  extractDocxDocument(makeDocx(body, options));
const warningsOf = (body: string, options?: Parameters<typeof makeDocx>[1]) =>
  extract(body, options).units.flatMap(({ warnings }) => warnings);

void test('DX-01: sections, headings, lists, tables and figures survive', () => {
  const extraction = extractDocxDocument(workbook());
  assert.equal(extraction.inventory.unitKind, 'section');
  assert.equal(extraction.units.length, 3);
  const [, soil, today] = extraction.units;
  // Labels that open the page stay with the heading they introduce.
  assert.ok(soil!.text.startsWith('SECTION 1\nReading the Soil\n'));
  assert.ok(today!.text.startsWith('SECTION 2\nSTEP\nWhere Am I Today?\n'));
  // Headings resolve through localized identifiers and inherited styles.
  assert.deepEqual(
    extraction.units.flatMap(({ blocks }) =>
      blocks
        .filter(({ kind }) => kind === 'heading')
        .map(({ text, headingLevel }) => [text, headingLevel]),
    ),
    [
      ['Garden Series', 1],
      ['Reading the Soil', 1],
      ['Where Am I Today?', 1],
    ],
  );
  const figure = soil!.figures[0]!;
  const caption = soil!.blocks.find(({ id }) => id === figure.captionBlockId);
  assert.equal(caption?.text, 'Figure 1. Three layers of soil.');
  assert.equal(figure.imageDigest, sha256(PICTURE));
  assert.equal(figure.altText, 'Three soil layers');
  assert.equal(figure.bbox, null);
  const layers = soil!.tables[0]!;
  assert.deepEqual([layers.rows, layers.cols], [3, 2]);
  assert.deepEqual(
    layers.cells.filter(({ header }) => header).map(({ text }) => text),
    ['Layer', 'What it holds'],
  );
  assert.equal(layers.cells[3]!.text, 'Roots\nWorms');
  assert.equal(
    soil!.blocks.find(({ id }) => id === layers.id)?.kind,
    'table',
    'a table shares its identifier with its linear text',
  );
  // Worksheet structure is retained, including cells left for the learner.
  const plan = today!.tables[1]!;
  assert.equal(plan.cells.filter(({ text }) => !text).length, 3);
  assert.equal(
    today!.blocks.find(({ text }) => text === 'Keep a notebook.')?.kind,
    'list_item',
  );
  assert.equal(
    extractDocxDocument(workbook()).digest,
    extraction.digest,
    'identity is deterministic',
  );
});

void test('DX-02: merged, offset and ragged table cells keep a complete grid', () => {
  const table = extract(
    tbl([
      tr([tc('Season', '<w:gridSpan w:val="2"/>'), tc('Task')]),
      tr([tc('Spring', '<w:vMerge w:val="restart"/>'), tc('Early'), tc('Sow')]),
      tr([tc('', '<w:vMerge/>'), tc('Late'), tc('Plant')]),
      tr([tc('Indented')], '<w:gridBefore w:val="1"/>'),
    ]),
  ).units[0]!.tables[0]!;
  assert.deepEqual([table.rows, table.cols], [4, 3]);
  const cell = (text: string) =>
    table.cells.find((candidate) => candidate.text === text)!;
  assert.equal(cell('Season').colSpan, 2);
  assert.equal(cell('Spring').rowSpan, 2);
  assert.equal(cell('Late').col, 1);
  assert.equal(cell('Indented').col, 1);
  assert.deepEqual(
    warningsOf(
      tbl([
        tr([
          '<w:tc>' +
            tbl([tr([tc('Inner text')])]) +
            p('Outer text') +
            '</w:tc>',
        ]),
      ]),
    ),
    ['nested_table_flattened'],
  );
});

void test('DX-03: excluded, repeated and added text is accounted for', () => {
  const fallback =
    '<mc:AlternateContent><mc:Choice><w:drawing><w:txbxContent>' +
    p('Boxed note') +
    '</w:txbxContent></w:drawing></mc:Choice><mc:Fallback><w:pict><w:txbxContent>' +
    p('Boxed note') +
    '</w:txbxContent></w:pict></mc:Fallback></mc:AlternateContent>';
  const extraction = extract(
    p({
      xml:
        run('Water &amp; light') +
        '<w:ins>' +
        run(' added') +
        '</w:ins><w:del><w:r><w:delText>removed</w:delText></w:r></w:del>' +
        '<w:moveFrom>' +
        run('moved away') +
        '</w:moveFrom>' +
        run(' secret', '<w:vanish/>') +
        run(' shown', '<w:vanish w:val="0"/>') +
        '<w:r><w:noBreakHyphen/><w:tab/><w:footnoteReference w:id="2"/></w:r>' +
        '<w:r>' +
        fallback +
        '</w:r><m:oMath><m:r><m:t>x=2</m:t></m:r></m:oMath>',
    }),
    {
      parts: [
        {
          name: 'word/footnotes.xml',
          data:
            '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:footnote w:id="2">' +
            p('A note with a source.') +
            '</w:footnote></w:footnotes>',
        },
        {
          name: 'word/footer1.xml',
          data:
            '<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
            p('Page footer') +
            '</w:ftr>',
        },
      ],
    },
  );
  const unit = extraction.units[0]!;
  assert.equal(
    unit.text,
    'Water &amp; light added shown-\tx=2\nA note with a source.\nBoxed note',
  );
  assert.deepEqual(unit.warnings, [
    'header_footer_omitted',
    'hidden_text_omitted',
    'math_structure_not_interpreted',
    'tracked_changes_resolved',
  ]);
});

void test('DX-04: text the structural reader cannot place fails extraction', () => {
  // A text run inside properties would otherwise disappear silently.
  assert.throws(
    () =>
      extract(p('Kept.') + '<w:p><w:pPr>' + run('Lost.') + '</w:pPr></w:p>'),
    /text accounting mismatch/,
  );
  assert.throws(
    () => extract(p('Kept.') + '<w:altChunk r:id="rId1"/>'),
    /embedded document part/,
  );
});

void test('DX-05: images are reported as unread and never fetched', () => {
  const body = p('Read the chart.') + p(image('rId9'));
  const external = {
    relationships:
      '<Relationship Id="rId9" TargetMode="External" Target="http://127.0.0.1:9/x.png"/>',
  };
  const unavailable = extract(body, external);
  assert.equal(unavailable.units[0]!.figures[0]!.imageDigest, null);
  assert.deepEqual(unavailable.units[0]!.warnings, ['image_unavailable']);
  const coverage = reconcileDocumentCoverage(
    extract(body, {
      parts: pictureParts,
      relationships: pictureRelationship,
    }),
  );
  assert.equal(coverage.complete, true);
  assert.deepEqual(coverage.findings, [
    {
      unit: 1,
      code: 'content_not_interpreted',
      blocking: false,
      detail: 'raster_content_not_interpreted',
    },
  ]);
  // A document that is only a picture has no readable content.
  const scan = extract(p(image('rId9')), {
    parts: pictureParts,
    relationships: pictureRelationship,
  });
  assert.equal(scan.units[0]!.disposition, 'unreadable');
  assert.equal(reconcileDocumentCoverage(scan).complete, false);
});

void test('DX-06: hostile and ambiguous packages are rejected', () => {
  const document = { name: 'word/document.xml', data: '<a/>' };
  const types = { name: '[Content_Types].xml', data: '<Types/>' };
  const cases: [string, () => Buffer, RegExp][] = [
    ['not a package', () => Buffer.alloc(64), /not a package/],
    ['truncated', () => workbook().subarray(0, 400), /not a package/],
    [
      'encrypted',
      () => makeZip([types, { ...document, flags: 1 }]),
      /encrypted/,
    ],
    [
      'understated size',
      () => makeZip([types, { ...document, data: 'a'.repeat(5000), size: 10 }]),
      /corrupt entry/,
    ],
    [
      'declared expansion',
      () => makeZip([types, { ...document, size: 2 ** 31 }]),
      /expanded size/,
    ],
    ['checksum', () => makeZip([types, { ...document, crc: 1 }]), /corrupt/],
    [
      'traversal',
      () => makeZip([types, document, { name: 'word/../../x', data: '' }]),
      /entry name/,
    ],
    [
      'duplicate',
      () =>
        makeZip([types, document, { ...document, name: 'WORD/document.xml' }]),
      /duplicate entry/,
    ],
    ['other package', () => makeZip([types]), /missing document part/],
    [
      'macros',
      () =>
        makeDocx(p('x'), {
          parts: [{ name: 'word/vbaProject.bin', data: 'x' }],
        }),
      /macros/,
    ],
    [
      'entity declaration',
      () => makeDocx(p('x'), { prolog: '<!DOCTYPE d [<!ENTITY e "x">]>' }),
      /document type declaration/,
    ],
    ['malformed', () => makeDocx('<w:p>'), /malformed XML/],
    [
      'nesting',
      () => makeDocx('<w:sdt>'.repeat(400) + '</w:sdt>'.repeat(400)),
      /nesting depth/,
    ],
    ['empty', () => makeDocx(''), /no content/],
  ];
  for (const [label, make, reason] of cases) {
    assert.throws(() => extractDocxDocument(make()), reason, label);
  }
});

void test('DX-07: coordinates are required for pages and refused for sections', () => {
  const extraction = extractDocxDocument(workbook());
  const rebuild = (unitKind: 'page' | 'section', x0: number | null) =>
    buildDocumentExtraction(
      {
        ...extraction,
        inventory: { ...extraction.inventory, unitKind },
      },
      extraction.engine,
      extraction.units.map((unit) => ({
        ...unit,
        tables: [],
        figures: [],
        blocks: unit.blocks.map((block) => ({
          ...block,
          bbox: x0 === null ? null : { x0, y0: 0, x1: 1, y1: 1 },
        })),
      })),
      extraction.metrics,
    );
  assert.throws(() => rebuild('section', 0), /geometry/);
  assert.throws(() => rebuild('page', null), /geometry/);
  assert.ok(rebuild('section', null).digest !== rebuild('page', 0).digest);
});

void test('DX-08: overlapping Word sources build one traceable package', async () => {
  const primary = workbook();
  const guide = makeDocx(
    p('Leader Notes', 'Titre1') +
      p('Healthy soil holds water and air.') +
      p('Allow ten minutes for questions.'),
  );
  const context = {
    organizationId: 'fixture-org',
    packageId: 'garden-series',
    revision: 1,
    now: 1000,
    profile: 'enrich' as const,
  };
  const grant = (bytes: Buffer, status = 'active') => ({
    grantId: 'grant-' + sha256(bytes).slice(0, 8),
    revision: '1',
    organizationId: 'fixture-org',
    sourceDigest: sha256(bytes),
    status,
    expiresAt: 2000,
    maximumProfile: 'enrich',
    purposes: ['local_production'],
    destinations: [],
  });
  const supporting = await prepareLocalDocxSource(
    guide,
    'guide',
    grant(guide),
    context,
    'supporting',
  );
  const start = supporting.extraction.raw.indexOf('Allow ten');
  const knowledge = await ingestLocalDocxDocumentKnowledge(
    primary,
    'workbook',
    grant(primary),
    context,
    [supporting],
    [
      {
        assetId: 'guide',
        citation: 'Leader notes',
        locator: {
          sourceDigest: supporting.extraction.sourceDigest,
          extractionDigest: supporting.extraction.digest,
          path: 'section/1',
          start,
          end: start + 'Allow ten minutes for questions.'.length,
        },
      },
    ],
  );
  assert.deepEqual(
    knowledge.manifest.sources.map(({ assetId, document }) => [
      assetId,
      document?.engineProfile,
    ]),
    [
      ['workbook', 'docx-structure/v1'],
      ['guide', 'docx-structure/v1'],
    ],
  );
  const blocks = knowledge.candidate.blocks;
  assert.ok(blocks.some(({ text }) => text.includes('Topsoil\tRoots\nWorms')));
  assert.equal(blocks.at(-1)!.text, 'Allow ten minutes for questions.');
  assert.equal(knowledge.readyForRelease, false);

  // Rights are checked before the bytes are parsed.
  const unreadable = Buffer.from('not a Word document at all');
  await assert.rejects(
    prepareLocalDocxSource(
      unreadable,
      'x',
      grant(unreadable, 'revoked'),
      context,
      'supporting',
    ),
    (error: Error) => !error.message.includes('Unsupported'),
  );
  // Section text without its verified extraction is not accepted.
  const unproven = { ...supporting };
  delete unproven.document;
  assert.throws(
    () => assembleLocalKnowledgePackage(context, unproven, [], []),
    /Unresolved document coverage/,
  );
  // A Word extraction cannot pass as a PDF.
  const extraction = extractDocxDocument(primary);
  const coverage = reconcileDocumentCoverage(extraction);
  assert.throws(() => projectPdfText(extraction, coverage), /Unresolved/);
  assert.equal(
    projectDocumentText(extraction, coverage).sections.length,
    extraction.units.length,
  );
});
