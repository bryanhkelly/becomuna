import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { deflateSync } from 'node:zlib';

/** Authored, rights-cleared PDF fixtures. No third-party source bytes.
 * A text page draws Helvetica lines; a scanned page draws only a grayscale
 * raster image (no text layer), as produced by a document scanner.
 */
export type FixtureLine = { text: string; x: number; y: number; size: number };
export type FixtureRaster = { width: number; height: number; pixels: Buffer };
export type FixturePage =
  | { kind: 'text'; lines: FixtureLine[] }
  | { kind: 'raster'; image: FixtureRaster }
  | { kind: 'blank' };

const execute = promisify(execFile);

function escapeText(text: string) {
  if (!/^[A-Za-z0-9 .,:;!?'()[\]-]*$/.test(text)) {
    throw new Error('Fixture text must be simple ASCII');
  }
  return text.replace(/[()\\]/g, (match) => '\\' + match);
}

export function makeDocumentFixturePdf(pages: readonly FixturePage[]): Buffer {
  const objects: Buffer[] = [];
  const add = (body: Buffer | string) => {
    objects.push(typeof body === 'string' ? Buffer.from(body, 'latin1') : body);
    return objects.length;
  };
  const catalog = add('');
  const tree = add('');
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const kids: number[] = [];
  for (const page of pages) {
    let content = '';
    let resources = '<< /Font << /F1 ' + font + ' 0 R >> >>';
    if (page.kind === 'text') {
      content = page.lines
        .map(
          (line) =>
            'BT /F1 ' +
            line.size +
            ' Tf ' +
            line.x +
            ' ' +
            line.y +
            ' Td (' +
            escapeText(line.text) +
            ') Tj ET',
        )
        .join('\n');
    } else if (page.kind === 'raster') {
      const { width, height, pixels } = page.image;
      if (pixels.length !== width * height) throw new Error('Raster size');
      const data = deflateSync(pixels);
      const image = add(
        Buffer.concat([
          Buffer.from(
            '<< /Type /XObject /Subtype /Image /Width ' +
              width +
              ' /Height ' +
              height +
              ' /ColorSpace /DeviceGray /BitsPerComponent 8' +
              ' /Filter /FlateDecode /Length ' +
              data.length +
              ' >>\nstream\n',
            'latin1',
          ),
          data,
          Buffer.from('\nendstream', 'latin1'),
        ]),
      );
      resources = '<< /XObject << /Im1 ' + image + ' 0 R >> >>';
      content = 'q 612 0 0 792 0 0 cm /Im1 Do Q';
    }
    const stream = add(
      '<< /Length ' +
        Buffer.byteLength(content, 'latin1') +
        ' >>\nstream\n' +
        content +
        '\nendstream',
    );
    kids.push(
      add(
        '<< /Type /Page /Parent ' +
          tree +
          ' 0 R /MediaBox [0 0 612 792] /Resources ' +
          resources +
          ' /Contents ' +
          stream +
          ' 0 R >>',
      ),
    );
  }
  objects[catalog - 1] = Buffer.from(
    '<< /Type /Catalog /Pages ' + tree + ' 0 R >>',
  );
  objects[tree - 1] = Buffer.from(
    '<< /Type /Pages /Count ' +
      kids.length +
      ' /Kids [' +
      kids.map((kid) => kid + ' 0 R').join(' ') +
      '] >>',
  );
  const chunks: Buffer[] = [
    Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1'),
  ];
  let length = chunks[0]!.length;
  const offsets: number[] = [];
  for (const [index, object] of objects.entries()) {
    offsets.push(length);
    const chunk = Buffer.concat([
      Buffer.from(index + 1 + ' 0 obj\n', 'latin1'),
      object,
      Buffer.from('\nendobj\n', 'latin1'),
    ]);
    chunks.push(chunk);
    length += chunk.length;
  }
  let trailer = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (const offset of offsets) {
    trailer += String(offset).padStart(10, '0') + ' 00000 n \n';
  }
  trailer +=
    'trailer\n<< /Size ' +
    (objects.length + 1) +
    ' /Root ' +
    catalog +
    ' 0 R >>\nstartxref\n' +
    length +
    '\n%%EOF\n';
  chunks.push(Buffer.from(trailer, 'latin1'));
  return Buffer.concat(chunks);
}

/** Simulates scanning: renders an authored text page with Poppler and
 * returns its grayscale pixels, discarding the text layer entirely.
 */
export async function scanFixturePage(
  lines: FixtureLine[],
  dpi = 150,
): Promise<FixtureRaster> {
  const directory = await mkdtemp(join(tmpdir(), 'becomuna-scan-'));
  try {
    const path = join(directory, 'page.pdf');
    await writeFile(path, makeDocumentFixturePdf([{ kind: 'text', lines }]));
    await execute('pdftoppm', [
      '-r',
      String(dpi),
      '-gray',
      '-singlefile',
      path,
      join(directory, 'page'),
    ]);
    const pgm = await readFile(join(directory, 'page.pgm'));
    const header = /^P5\s+(\d+)\s+(\d+)\s+255\s/.exec(
      pgm.subarray(0, 64).toString('latin1'),
    );
    if (!header) throw new Error('Unexpected raster format');
    const width = Number(header[1]);
    const height = Number(header[2]);
    const pixels = pgm.subarray(header[0].length);
    if (pixels.length !== width * height) throw new Error('Raster size');
    return { width, height, pixels: Buffer.from(pixels) };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export const textPage = (...texts: string[]): FixturePage => ({
  kind: 'text',
  lines: texts.map((text, index) => ({
    text,
    x: 72,
    y: 700 - index * 28,
    size: 14,
  })),
});
