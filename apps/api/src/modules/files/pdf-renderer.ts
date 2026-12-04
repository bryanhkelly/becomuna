import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
import {
  resolveDocumentDesign,
  type DocumentDesign,
  type DocumentFont,
} from './document-design.js';
import {
  createHtmlDocumentRenderer,
  escapeDocumentText,
  type DocumentContent,
  type RenderedDocument,
} from './document-renderer.js';

export interface PdfDocumentRenderer {
  render(
    content: Readonly<DocumentContent>,
    design?: Readonly<DocumentDesign>,
  ): Promise<RenderedDocument>;
}

const maximumBytes = 10 * 1024 * 1024;
const renderTimeoutMs = 30_000;

function marginTemplate(text: string, pageNumbers = false): string {
  return (
    '<div style="width:100%;margin:0 0.6in;font:9px Arial,sans-serif;color:#4b5563;display:flex;justify-content:space-between">' +
    '<span>' +
    escapeDocumentText(text) +
    '</span>' +
    (pageNumbers
      ? '<span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>'
      : '') +
    '</div>'
  );
}

/** A bounded, server-side renderer of generated content only. No arbitrary
 * HTML, file navigation, remote fonts, network access or tenant scripts.
 */
export function createPdfDocumentRenderer(
  font?: DocumentFont,
): PdfDocumentRenderer {
  const htmlRenderer = createHtmlDocumentRenderer(font);
  let busy = false;
  return {
    async render(content, designInput) {
      const design = resolveDocumentDesign(designInput);
      const html = htmlRenderer.render(content, design);
      if (busy) throw new Error('PDF renderer is busy');
      busy = true;
      try {
        const browser = await chromium.launch({
          headless: true,
          timeout: 10_000,
        });
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const render = async () => {
            const context = await browser.newContext({
              javaScriptEnabled: false,
              serviceWorkers: 'block',
            });
            context.setDefaultTimeout(10_000);
            await context.route('**/*', (route) => route.abort());
            const page = await context.newPage();
            await page.setContent(Buffer.from(html.bytes).toString('utf8'), {
              waitUntil: 'load',
              timeout: 10_000,
            });
            return page.pdf({
              format: design.format,
              printBackground: true,
              displayHeaderFooter: true,
              headerTemplate: marginTemplate(design.headerText),
              footerTemplate: marginTemplate(
                design.footerText,
                design.pageNumbers,
              ),
              margin: {
                top: design.margins.top + 'in',
                right: design.margins.right + 'in',
                bottom: design.margins.bottom + 'in',
                left: design.margins.left + 'in',
              },
            });
          };
          const deadline = new Promise<never>((_resolve, reject) => {
            timer = setTimeout(
              () => reject(new Error('PDF render timed out')),
              renderTimeoutMs,
            );
          });
          const bytes = await Promise.race([render(), deadline]);
          if (
            bytes.byteLength > maximumBytes ||
            bytes.subarray(0, 5).toString('ascii') !== '%PDF-'
          ) {
            throw new Error('PDF output is invalid');
          }
          return {
            contentType: 'application/pdf',
            bytes,
            sha256: createHash('sha256').update(bytes).digest('hex'),
            renderer: 'chromium-pdf-v1',
          };
        } finally {
          if (timer) clearTimeout(timer);
          await browser.close();
        }
      } finally {
        busy = false;
      }
    },
  };
}
