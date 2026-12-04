import { createHash } from 'node:crypto';

export interface DocumentContent {
  title: string;
  issuer: string;
  accentColor: string;
  sections: ReadonlyArray<{
    heading: string;
    paragraphs: readonly string[];
  }>;
}

export interface RenderedDocument {
  contentType: string;
  bytes: Uint8Array;
  sha256: string;
  renderer: string;
}

export interface DocumentRenderer {
  render(content: Readonly<DocumentContent>): RenderedDocument;
}

function escapeText(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Print-ready, deterministic HTML. No external URLs, scripts or raw markup.
 * Domain owners supply authorized immutable content and persist via Files.
 */
export const htmlDocumentRenderer: DocumentRenderer = {
  render(content) {
    if (
      !content.title.trim() ||
      !content.issuer.trim() ||
      !/^#[0-9a-fA-F]{6}$/.test(content.accentColor) ||
      content.sections.length > 100 ||
      content.sections.some((section) => section.paragraphs.length > 100)
    ) {
      throw new Error('Document content is invalid');
    }
    const text = [
      content.title,
      content.issuer,
      ...content.sections.flatMap((s) => [s.heading, ...s.paragraphs]),
    ];
    if (text.reduce((size, part) => size + part.length, 0) > 100_000) {
      throw new Error('Document content is too large');
    }
    const sections = content.sections
      .map(
        (section) =>
          '<section><h2>' +
          escapeText(section.heading) +
          '</h2>' +
          section.paragraphs
            .map((paragraph) => '<p>' + escapeText(paragraph) + '</p>')
            .join('') +
          '</section>',
      )
      .join('');
    const markup =
      '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">' +
      '<title>' +
      escapeText(content.title) +
      '</title><style>@page{margin:20mm}body{font:12pt system-ui,sans-serif;color:#17202a}' +
      'header{border-bottom:3px solid ' +
      content.accentColor +
      ';padding-bottom:12pt}h1{font-size:24pt}h2{font-size:15pt;break-after:avoid}' +
      'p{white-space:pre-wrap;overflow-wrap:anywhere}section{margin-top:16pt}' +
      '</style></head><body><header><p>' +
      escapeText(content.issuer) +
      '</p><h1>' +
      escapeText(content.title) +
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
