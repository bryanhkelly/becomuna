import { createHash } from 'node:crypto';
import {
  resolveDocumentDesign,
  type DocumentDesign,
  type DocumentFont,
} from './document-design.js';

export interface DocumentTable {
  headers: readonly string[];
  rows: ReadonlyArray<readonly string[]>;
}

export interface DocumentContent {
  title: string;
  issuer: string;
  accentColor: string;
  sections: ReadonlyArray<{
    heading: string;
    paragraphs: readonly string[];
    table?: DocumentTable;
    pageBreakBefore?: boolean;
  }>;
}

export interface RenderedDocument {
  contentType: string;
  bytes: Uint8Array;
  sha256: string;
  renderer: string;
}

export interface DocumentRenderer {
  render(
    content: Readonly<DocumentContent>,
    design?: Readonly<DocumentDesign>,
  ): RenderedDocument;
}

export function escapeDocumentText(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function validateTable(table: DocumentTable): void {
  if (
    table.headers.length < 1 ||
    table.headers.length > 12 ||
    table.rows.length > 500 ||
    table.rows.some((row) => row.length !== table.headers.length)
  ) {
    throw new Error('Document table is invalid');
  }
}

function renderTable(table: DocumentTable): string {
  const header = table.headers
    .map((cell) => '<th scope="col">' + escapeDocumentText(cell) + '</th>')
    .join('');
  const rows = table.rows
    .map((row) => {
      const cells = row
        .map((cell) => '<td>' + escapeDocumentText(cell) + '</td>')
        .join('');
      return '<tr>' + cells + '</tr>';
    })
    .join('');
  return (
    '<table><thead><tr>' +
    header +
    '</tr></thead><tbody>' +
    rows +
    '</tbody></table>'
  );
}

function embeddedFontStyle(font?: DocumentFont): string {
  if (!font) return '';
  const bytes = Buffer.from(font.woff2);
  if (
    bytes.length < 48 ||
    bytes.length > 1_000_000 ||
    bytes.subarray(0, 4).toString('ascii') !== 'wOF2'
  ) {
    throw new Error('Document font asset is invalid');
  }
  return (
    '@font-face{font-family:DocumentBrand;src:url(data:font/woff2;base64,' +
    bytes.toString('base64') +
    ') format(woff2);font-weight:normal;font-style:normal}'
  );
}

/** Print-ready HTML. Content is escaped; styles are resolved from typed tokens.
 * Domain owners supply authorized immutable content and persist via Files.
 */
export function createHtmlDocumentRenderer(
  font?: DocumentFont,
): DocumentRenderer {
  const fontStyle = embeddedFontStyle(font);
  return {
    render(content, designInput) {
      const design = resolveDocumentDesign(designInput);
      if (
        !content.title.trim() ||
        content.title.length > 300 ||
        !content.issuer.trim() ||
        content.issuer.length > 300 ||
        !/^#[0-9a-fA-F]{6}$/.test(content.accentColor) ||
        content.sections.length > 100 ||
        content.sections.some((section) => section.paragraphs.length > 100)
      ) {
        throw new Error('Document content is invalid');
      }
      let totalCells = 0;
      for (const section of content.sections) {
        if (section.table) {
          validateTable(section.table);
          const { rows, headers } = section.table;
          totalCells += rows.length * headers.length;
        }
      }
      if (totalCells > 10_000) {
        throw new Error('Document has too many table cells');
      }
      const text = [
        content.title,
        content.issuer,
        ...content.sections.flatMap((s) => [
          s.heading,
          ...s.paragraphs,
          ...(s.table ? [...s.table.headers, ...s.table.rows.flat()] : []),
        ]),
      ];
      if (text.reduce((size, part) => size + part.length, 0) > 100_000) {
        throw new Error('Document content is too large');
      }
      const sections = content.sections
        .map(
          (section) =>
            '<section' +
            (section.pageBreakBefore ? ' class="new-page"' : '') +
            '><h2>' +
            escapeDocumentText(section.heading) +
            '</h2>' +
            section.paragraphs
              .map(
                (paragraph) => '<p>' + escapeDocumentText(paragraph) + '</p>',
              )
              .join('') +
            (section.table ? renderTable(section.table) : '') +
            '</section>',
        )
        .join('');
      const family =
        design.fontFamily === 'serif' ? 'Georgia,serif' : 'Arial,sans-serif';
      const fontFamily = font ? 'DocumentBrand,' + family : family;
      const watermark = design.watermark
        ? '<div class="watermark" aria-hidden="true">' +
          escapeDocumentText(design.watermark) +
          '</div>'
        : '';
      const markup =
        '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; font-src data:">' +
        '<title>' +
        escapeDocumentText(content.title) +
        '</title><style>' +
        fontStyle +
        'body{margin:0;font-family:' +
        fontFamily +
        ';font-size:' +
        design.bodySizePt +
        'pt;line-height:' +
        design.lineHeight +
        ';color:#101d39;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
        'header{border-bottom:3px solid ' +
        content.accentColor +
        ';padding-bottom:12pt}h1{font-size:24pt}h2{font-size:15pt;break-after:avoid}' +
        'p{white-space:pre-wrap;overflow-wrap:anywhere}section{margin-top:16pt}' +
        '.new-page{break-before:page}table{border-collapse:collapse;width:100%;table-layout:fixed}' +
        'thead{display:table-header-group}tr{break-inside:avoid}th,td{border:1px solid #e2e8f0;padding:5pt;text-align:left;overflow-wrap:anywhere;vertical-align:top}' +
        'th{background:#eef2f7}.watermark{position:fixed;top:40%;left:5%;width:90%;transform:rotate(-28deg);text-align:center;color:#101d39;opacity:.07;font-size:52pt;z-index:-1}' +
        '</style></head><body>' +
        watermark +
        '<header><p>' +
        escapeDocumentText(content.issuer) +
        '</p><h1>' +
        escapeDocumentText(content.title) +
        '</h1></header><main>' +
        sections +
        '</main></body></html>';
      const bytes = Buffer.from(markup, 'utf8');
      return {
        contentType: 'text/html; charset=utf-8',
        bytes,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        renderer: 'html-v1',
      };
    },
  };
}

export const htmlDocumentRenderer = createHtmlDocumentRenderer();
