import { crc32, deflateRawSync } from 'node:zlib';

/** Authored, rights-cleared Word fixtures. No third-party source content. */
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

export type ZipEntry = {
  name: string;
  data: Buffer | string;
  /** Overrides used to build deliberately invalid packages. */
  flags?: number;
  size?: number;
  crc?: number;
};

export function makeZip(entries: readonly ZipEntry[]): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const data = Buffer.from(entry.data);
    const packed = deflateRawSync(data);
    const name = Buffer.from(entry.name);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(entry.flags ?? 0, 2);
    common.writeUInt16LE(8, 4);
    common.writeUInt32LE(entry.crc ?? crc32(data), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(entry.size ?? data.length, 18);
    common.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([
      Buffer.from([0x50, 0x4b, 3, 4]),
      common,
      name,
      packed,
    ]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    central.push(
      Buffer.concat([
        Buffer.from([0x50, 0x4b, 1, 2, 20, 0]),
        common,
        tail,
        name,
      ]),
    );
    locals.push(local);
    offset += local.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const escape = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;');

export const run = (text: string, properties = '') =>
  '<w:r>' +
  (properties && '<w:rPr>' + properties + '</w:rPr>') +
  '<w:t xml:space="preserve">' +
  escape(text) +
  '</w:t></w:r>';

/** A paragraph of text, or of prepared markup when given an object. */
export const p = (
  content: string | { xml: string },
  style = '',
  properties = '',
) =>
  '<w:p><w:pPr>' +
  (style && '<w:pStyle w:val="' + style + '"/>') +
  properties +
  '</w:pPr>' +
  (typeof content === 'string' ? run(content) : content.xml) +
  '</w:p>';

export const NEW_PAGE = '<w:pageBreakBefore/>';

export const tc = (text: string, properties = '') =>
  '<w:tc><w:tcPr>' +
  properties +
  '</w:tcPr>' +
  (text ? text.split('\n').map((line) => p(line)) : [p({ xml: '' })]).join('') +
  '</w:tc>';

export const tr = (cells: readonly string[], properties = '') =>
  '<w:tr><w:trPr>' + properties + '</w:trPr>' + cells.join('') + '</w:tr>';

export const tbl = (rows: readonly string[]) =>
  '<w:tbl><w:tblPr/><w:tblGrid/>' + rows.join('') + '</w:tbl>';

export const image = (relationship: string, altText = '') => ({
  xml:
    '<w:r><w:drawing><wp:inline><wp:docPr id="1" name="Picture"' +
    (altText && ' descr="' + altText + '"') +
    '/><a:graphic><a:graphicData><a:blip r:embed="' +
    relationship +
    '"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>',
});

const STYLES =
  '<w:styles xmlns:w="' +
  W +
  '">' +
  [
    // Localized identifiers: only the canonical name identifies a heading.
    ['Titre', 'Title', ''],
    ['Titre1', 'heading 1', ''],
    ['Titre2', 'heading 2', ''],
    ['Eyebrow1', 'Custom Section', 'Titre1'],
    ['Liste', 'List Paragraph', ''],
    ['Legende', 'caption', ''],
  ]
    .map(
      ([id, name, base]) =>
        '<w:style w:type="paragraph" w:styleId="' +
        id +
        '"><w:name w:val="' +
        name +
        '"/>' +
        (base && '<w:basedOn w:val="' + base + '"/>') +
        '</w:style>',
    )
    .join('') +
  '</w:styles>';

export function makeDocx(
  body: string,
  options: {
    parts?: readonly ZipEntry[];
    relationships?: string;
    prolog?: string;
  } = {},
): Buffer {
  return makeZip([
    { name: '[Content_Types].xml', data: '<Types/>' },
    {
      name: 'word/document.xml',
      data:
        (options.prolog ?? '') +
        '<w:document xmlns:w="' +
        W +
        '" xmlns:r="' +
        R +
        '" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"' +
        ' xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"' +
        ' xmlns:wp="urn:fixture:wp" xmlns:a="urn:fixture:a"><w:body>' +
        body +
        '<w:sectPr/></w:body></w:document>',
    },
    { name: 'word/styles.xml', data: STYLES },
    {
      name: 'word/_rels/document.xml.rels',
      data:
        '<Relationships xmlns="urn:fixture:rels">' +
        (options.relationships ?? '') +
        '</Relationships>',
    },
    ...(options.parts ?? []),
  ]);
}
