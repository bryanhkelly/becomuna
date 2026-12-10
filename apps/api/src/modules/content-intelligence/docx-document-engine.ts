import { posix } from 'node:path';
import { SaxesParser } from 'saxes';
import { sha256 } from '../../foundation/semantic-identity.js';
import {
  buildDocumentExtraction,
  DOCUMENT_LIMITS,
  DOCX_MEDIA_TYPE,
  type DocumentExtraction,
  type ExtractedFigure,
  type ExtractedTable,
  type ExtractedUnit,
  type LayoutBlock,
  type TableCell,
} from './document-extraction.js';
import { openOoxmlPackage, type OoxmlPackage } from './ooxml-package.js';

const ENGINE_REVISION = 'becomuna-docx 1; saxes 6.0.0';
const MAX_XML_BYTES = 32 * 1024 * 1024;
const MAX_DEPTH = 200;

const WORD = new Set([
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  'http://purl.oclc.org/ooxml/wordprocessingml/main',
]);
const MATH = new Set([
  'http://schemas.openxmlformats.org/officeDocument/2006/math',
  'http://purl.oclc.org/ooxml/officeDocument/math',
]);
const RELATIONSHIPS = new Set([
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  'http://purl.oclc.org/ooxml/officeDocument/relationships',
]);

function fail(reason: string): never {
  throw new Error('Unsupported Word document: ' + reason);
}

type Attribute = { uri: string; local: string; value: string };
type Element = {
  uri: string;
  name: string;
  attributes: Attribute[];
  children: Element[];
  text: string;
};

/** Strict parse with no DTD, so no entity expansion or external reference. */
function parseXml(bytes: Buffer): Element {
  if (bytes.length > MAX_XML_BYTES) fail('part size');
  let source: string;
  try {
    source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return fail('encoding');
  }
  const parser = new SaxesParser({ xmlns: true });
  const root: Element = {
    uri: '',
    name: '',
    attributes: [],
    children: [],
    text: '',
  };
  const stack = [root];
  const append = (value: string) => {
    stack.at(-1)!.text += value;
  };
  parser.on('doctype', () => fail('document type declaration'));
  parser.on('error', () => fail('malformed XML'));
  parser.on('opentag', (tag) => {
    if (stack.length > MAX_DEPTH) fail('nesting depth');
    const element: Element = {
      uri: tag.uri,
      name: tag.local,
      attributes: Object.values(tag.attributes).map(
        ({ uri, local, value }) => ({ uri, local, value }),
      ),
      children: [],
      text: '',
    };
    stack.at(-1)!.children.push(element);
    stack.push(element);
  });
  parser.on('text', append);
  parser.on('cdata', append);
  parser.on('closetag', () => {
    stack.pop();
  });
  parser.write(source).close();
  return root.children[0] ?? fail('empty part');
}

const isWord = (element: Element, name: string) =>
  element.name === name && WORD.has(element.uri);

const child = (element: Element | undefined, name: string) =>
  element?.children.find((item) => isWord(item, name));

const attribute = (element: Element | undefined, name: string) =>
  element?.attributes.find(
    (item) => item.local === name && (WORD.has(item.uri) || item.uri === ''),
  )?.value;

const relationshipId = (element: Element, name: string) =>
  element.attributes.find(
    (item) => item.local === name && RELATIONSHIPS.has(item.uri),
  )?.value;

/** Boolean properties are on when present unless explicitly switched off. */
function toggled(element: Element | undefined) {
  if (!element) return false;
  return !['0', 'false', 'off'].includes(attribute(element, 'val') ?? '1');
}

function descendants(element: Element, name: string): Element[] {
  return element.children.flatMap((item) => [
    ...(item.name === name ? [item] : []),
    ...descendants(item, name),
  ]);
}

const textRuns = (element: Element) =>
  descendants(element, 't').filter(({ uri }) => WORD.has(uri));

const visible = (value: string) => value.replace(/\s/g, '').length;

function outlineLevel(properties: Element | undefined) {
  const outline = attribute(child(properties, 'outlineLvl'), 'val');
  return outline && /^[0-5]$/.test(outline) ? Number(outline) + 1 : null;
}

type Style = { name: string; level: number | null; list: boolean };

function readStyles(document: OoxmlPackage) {
  const styles = new Map<string, Style & { basedOn: string | undefined }>();
  if (document.has('word/styles.xml')) {
    for (const style of parseXml(document.read('word/styles.xml')).children) {
      const id = attribute(style, 'styleId');
      if (!isWord(style, 'style') || !id) continue;
      const name = (attribute(child(style, 'name'), 'val') ?? '').toLowerCase();
      const properties = child(style, 'pPr');
      const heading = /^heading ([1-6])$/.exec(name)?.[1];
      styles.set(id, {
        name,
        level: heading
          ? Number(heading)
          : name === 'title'
            ? 1
            : outlineLevel(properties),
        list: !!child(properties, 'numPr') || name === 'list paragraph',
        basedOn: attribute(child(style, 'basedOn'), 'val'),
      });
    }
  }
  return (id: string | undefined): Style => {
    const result: Style = { name: '', level: null, list: false };
    const seen = new Set<string>();
    let current = id;
    while (current && !seen.has(current)) {
      seen.add(current);
      const style = styles.get(current);
      if (!style) break;
      result.name ||= style.name;
      result.level ??= style.level;
      result.list ||= style.list;
      current = style.basedOn;
    }
    return result;
  };
}

/** Relationship id to package part; null marks an external target, which is
 * reported as unavailable and never requested. */
function readRelationships(document: OoxmlPackage) {
  const targets = new Map<string, string | null>();
  const part = 'word/_rels/document.xml.rels';
  if (!document.has(part)) return targets;
  for (const item of parseXml(document.read(part)).children) {
    const value = (name: string) =>
      item.attributes.find(({ local }) => local === name)?.value;
    const id = value('Id');
    const target = value('Target');
    if (item.name !== 'Relationship' || !id || !target) continue;
    const path = target.startsWith('/') ? target.slice(1) : 'word/' + target;
    targets.set(
      id,
      value('TargetMode') === 'External' ? null : posix.normalize(path),
    );
  }
  return targets;
}

function readNotes(document: OoxmlPackage) {
  const notes = new Map<string, string>();
  for (const kind of ['footnote', 'endnote']) {
    const part = 'word/' + kind + 's.xml';
    if (!document.has(part)) continue;
    for (const note of parseXml(document.read(part)).children) {
      const id = attribute(note, 'id');
      const text = descendants(note, 'p')
        .map((paragraph) =>
          textRuns(paragraph)
            .map((run) => run.text)
            .join(''),
        )
        .join(' ')
        .trim();
      if (id && text) notes.set(kind + ':' + id, text);
    }
  }
  return notes;
}

type Picture = { imageDigest: string | null; altText: string | null };
type Paragraph = {
  type: 'paragraph';
  text: string;
  kind: 'heading' | 'list_item' | 'caption' | 'paragraph';
  level: number | null;
  startsPage: boolean;
  pictures: Picture[];
  warnings: Set<string>;
};
type Table = {
  type: 'table';
  text: string;
  grid: Pick<ExtractedTable, 'rows' | 'cols' | 'cells'>;
  pictures: Picture[];
  warnings: Set<string>;
};
type Item = Paragraph | Table;

/** Structural reader. `excluded` counts visible source characters left out on
 * purpose; `added` counts visible characters that are not body text runs.
 * Both feed the text accounting that proves nothing else was lost. */
class BodyReader {
  excluded = 0;
  added = 0;
  private readonly document: OoxmlPackage;
  private readonly style: (id: string | undefined) => Style;
  private readonly relationships: Map<string, string | null>;
  private readonly notes: Map<string, string>;

  constructor(document: OoxmlPackage) {
    this.document = document;
    this.style = readStyles(document);
    this.relationships = readRelationships(document);
    this.notes = readNotes(document);
  }

  items(element: Element): Item[] {
    return element.children.flatMap((item): Item[] => {
      if (isWord(item, 'p')) return this.paragraph(item);
      if (isWord(item, 'tbl')) {
        const table = this.table(item);
        return table.grid.rows && table.grid.cols ? [table] : [];
      }
      if (isWord(item, 'altChunk')) return fail('embedded document part');
      if (item.name === 'Fallback') {
        this.exclude(item);
        return [];
      }
      return this.items(item);
    });
  }

  private exclude(element: Element) {
    const count = textRuns(element).reduce(
      (sum, run) => sum + visible(run.text),
      0,
    );
    this.excluded += count;
    return count > 0;
  }

  private add(text: string) {
    this.added += visible(text);
    return text;
  }

  private picture(element: Element, warnings: Set<string>): Picture {
    const altText =
      descendants(element, 'docPr')[0]
        ?.attributes.find(({ local }) => local === 'descr')
        ?.value.trim()
        .slice(0, 2_000) || null;
    const reference = [
      ...descendants(element, 'blip').map(
        (blip) => relationshipId(blip, 'embed') ?? relationshipId(blip, 'link'),
      ),
      ...descendants(element, 'imagedata').map((image) =>
        relationshipId(image, 'id'),
      ),
    ].find((id) => id !== undefined);
    if (!reference) {
      warnings.add('drawing_not_interpreted');
      return { imageDigest: null, altText };
    }
    const target = this.relationships.get(reference);
    if (!target || !this.document.has(target)) {
      warnings.add('image_unavailable');
      return { imageDigest: null, altText };
    }
    warnings.add('raster_content_not_interpreted');
    return { imageDigest: sha256(this.document.read(target)), altText };
  }

  private paragraph(element: Element): Item[] {
    const properties = child(element, 'pPr');
    const style = this.style(attribute(child(properties, 'pStyle'), 'val'));
    const warnings = new Set<string>();
    const pictures: Picture[] = [];
    const attached: Item[] = [];
    let startsPage = toggled(child(properties, 'pageBreakBefore'));
    let text = '';
    const visit = (node: Element): void => {
      if (MATH.has(node.uri)) {
        if (node.name === 't') text += this.add(node.text);
        else warnings.add('math_structure_not_interpreted');
        node.children.forEach(visit);
        return;
      }
      // A fallback repeats the preferred representation of the same content.
      if (node.name === 'Fallback') {
        this.exclude(node);
        return;
      }
      if (!WORD.has(node.uri)) {
        node.children.forEach(visit);
        return;
      }
      switch (node.name) {
        case 'pPr':
        case 'rPr':
          return;
        case 't':
          text += node.text.replace(/[\r\n\t]/g, ' ');
          return;
        case 'tab':
        case 'ptab':
          text += '\t';
          return;
        case 'br':
          if (attribute(node, 'type') !== 'page') text += '\n';
          else if (!text.trim()) startsPage = true;
          return;
        case 'cr':
          text += '\n';
          return;
        case 'noBreakHyphen':
          text += this.add('-');
          return;
        case 'sym':
          text += this.add('�');
          warnings.add('symbol_not_decoded');
          return;
        case 'r':
          if (toggled(child(child(node, 'rPr'), 'vanish'))) {
            if (this.exclude(node)) warnings.add('hidden_text_omitted');
            return;
          }
          break;
        case 'del':
        case 'moveFrom':
          this.exclude(node);
          warnings.add('tracked_changes_resolved');
          return;
        case 'ins':
        case 'moveTo':
          warnings.add('tracked_changes_resolved');
          break;
        case 'footnoteReference':
        case 'endnoteReference': {
          const kind = node.name.replace('Reference', '');
          const note = this.notes.get(kind + ':' + attribute(node, 'id'));
          if (note) {
            attached.push({
              type: 'paragraph',
              text: this.add(note) && note,
              kind: 'paragraph',
              level: null,
              startsPage: false,
              pictures: [],
              warnings: new Set(),
            });
          }
          return;
        }
        case 'object':
          warnings.add('embedded_object_not_interpreted');
          break;
        case 'drawing':
        case 'pict':
          if (
            !descendants(node, 'txbxContent').length ||
            descendants(node, 'blip').length
          ) {
            pictures.push(this.picture(node, warnings));
          }
          break;
        case 'txbxContent':
          attached.push(...this.items(node));
          return;
        default:
      }
      node.children.forEach(visit);
    };
    element.children.forEach(visit);
    text = text.trim();
    const level = text ? (style.level ?? outlineLevel(properties)) : null;
    const kind =
      level !== null
        ? 'heading'
        : style.name === 'caption'
          ? 'caption'
          : child(properties, 'numPr') || style.list
            ? 'list_item'
            : 'paragraph';
    return [
      {
        type: 'paragraph',
        text,
        kind,
        level,
        startsPage,
        pictures,
        warnings,
      },
      ...attached,
    ];
  }

  /** Direct children of a kind, looking through content controls. */
  private wrapped(element: Element, name: string): Element[] {
    return element.children.flatMap((item) => {
      if (isWord(item, name)) return [item];
      return ['sdt', 'sdtContent', 'customXml', 'ins'].some((wrapper) =>
        isWord(item, wrapper),
      )
        ? this.wrapped(item, name)
        : [];
    });
  }

  private table(element: Element): Table {
    const pictures: Picture[] = [];
    const warnings = new Set<string>();
    const cells: TableCell[] = [];
    const lines: string[] = [];
    /** Column to the cell a vertical merge continues into. */
    const open = new Map<number, TableCell>();
    const widths: number[] = [];
    const span = (node: Element | undefined, minimum: number) => {
      const value = Number(attribute(node, 'val') ?? minimum);
      if (!Number.isSafeInteger(value) || value < minimum || value > 1_000) {
        fail('table span');
      }
      return value;
    };
    for (const row of this.wrapped(element, 'tr')) {
      const properties = child(row, 'trPr');
      if (child(properties, 'del')) {
        this.exclude(row);
        warnings.add('tracked_changes_resolved');
        continue;
      }
      const index = widths.length;
      const header = toggled(child(properties, 'tblHeader'));
      const empty = (col: number, colSpan: number) => {
        if (!colSpan) return;
        cells.push({ row: index, col, rowSpan: 1, colSpan, header, text: '' });
      };
      const line: string[] = [];
      let col = span(child(properties, 'gridBefore'), 0);
      empty(0, col);
      for (const cell of this.wrapped(row, 'tc')) {
        const settings = child(cell, 'tcPr');
        const colSpan = span(child(settings, 'gridSpan'), 1);
        const merge = child(settings, 'vMerge');
        const content = this.items(cell);
        for (const item of content) {
          pictures.push(...item.pictures);
          item.warnings.forEach((warning) => warnings.add(warning));
          if (item.type === 'table') warnings.add('nested_table_flattened');
        }
        const text = content
          .map((item) => item.text)
          .filter(Boolean)
          .join('\n');
        if (text) line.push(text);
        const above = open.get(col);
        if (
          merge &&
          attribute(merge, 'val') !== 'restart' &&
          above?.colSpan === colSpan &&
          above.row + above.rowSpan === index
        ) {
          above.rowSpan++;
          if (text) above.text += (above.text ? '\n' : '') + text;
        } else {
          const item = { row: index, col, rowSpan: 1, colSpan, header, text };
          cells.push(item);
          if (merge) open.set(col, item);
          else open.delete(col);
        }
        col += colSpan;
      }
      const after = span(child(properties, 'gridAfter'), 0);
      empty(col, after);
      widths.push(col + after);
      if (line.length) lines.push(line.join('\t'));
    }
    // Ragged rows are padded so every grid position is accounted for.
    const cols = Math.max(0, ...widths);
    widths.forEach((width, row) => {
      if (width === cols) return;
      cells.push({
        row,
        col: width,
        rowSpan: 1,
        colSpan: cols - width,
        header: false,
        text: '',
      });
    });
    return {
      type: 'table',
      text: lines.join('\n'),
      grid: { rows: widths.length, cols, cells },
      pictures,
      warnings,
    };
  }
}

/** Splits at level-1 headings. Short labels that open the same page, such as
 * "SECTION 2", stay with the heading they introduce. A section too large for
 * one unit continues in the next; nothing is truncated.
 */
function splitSections(items: readonly Item[]): Item[][] {
  const starts = new Set<number>();
  items.forEach((item, index) => {
    if (item.type !== 'paragraph' || item.level !== 1) return;
    let start = index;
    for (let back = index; back >= Math.max(0, index - 3); back--) {
      const prior = items[back]!;
      if (prior.type === 'table') break;
      if (back < index && (prior.level !== null || prior.text.length > 120)) {
        break;
      }
      if (prior.startsPage) {
        start = back;
        break;
      }
    }
    starts.add(start);
  });
  const result: Item[][] = [];
  let length = 0;
  let tables = 0;
  items.forEach((item, index) => {
    const current = result.at(-1);
    if (
      !current ||
      starts.has(index) ||
      current.length >= 500 ||
      tables >= DOCUMENT_LIMITS.maxTablesPerUnit ||
      length + item.text.length > DOCUMENT_LIMITS.maxUnitText / 2
    ) {
      result.push([item]);
      length = 0;
      tables = 0;
    } else {
      current.push(item);
    }
    length += item.text.length;
    if (item.type === 'table') tables++;
  });
  // Keep anything that carries evidence, including wordless worksheets.
  return result.filter((section) =>
    section.some(
      (item) => item.text || item.pictures.length || item.type === 'table',
    ),
  );
}

const CAPTION = /^(?:figure|fig\.)\s*\d+/i;

function buildUnit(items: readonly Item[], index: number): ExtractedUnit {
  const blocks: LayoutBlock[] = [];
  const tables: ExtractedTable[] = [];
  const figures: ExtractedFigure[] = [];
  const warnings = new Set(items.flatMap((item) => [...item.warnings]));
  const blockOf = new Map<Item, LayoutBlock>();
  let text = '';
  for (const item of items) {
    let id = 'b' + (blocks.length + 1);
    if (item.type === 'table') {
      // A table and its linear text share one identifier.
      id = 't' + (tables.length + 1);
      tables.push({ id, bbox: null, ...item.grid });
    }
    if (!item.text) continue;
    if (text) text += '\n';
    const block: LayoutBlock = {
      id,
      kind: item.type === 'table' ? 'table' : item.kind,
      readingOrder: blocks.length,
      bbox: null,
      start: text.length,
      end: text.length + item.text.length,
      text: item.text,
      confidence: null,
      headingLevel: item.type === 'table' ? null : item.level,
    };
    text += item.text;
    blocks.push(block);
    blockOf.set(item, block);
  }
  const content = items.filter((item) => item.text || item.pictures.length);
  content.forEach((item, position) => {
    if (!item.pictures.length) return;
    // A caption is the figure's own paragraph or an adjacent one.
    const caption = [item, content[position + 1], content[position - 1]].find(
      (near) =>
        near?.type === 'paragraph' &&
        near.text &&
        (near.kind === 'caption' ||
          (near.kind === 'paragraph' && CAPTION.test(near.text))),
    );
    const block = caption && blockOf.get(caption);
    if (block) block.kind = 'caption';
    for (const picture of item.pictures) {
      figures.push({
        id: 'f' + (figures.length + 1),
        bbox: null,
        captionBlockId: block?.id ?? null,
        ...picture,
      });
    }
  });
  if (!text) warnings.add('no_digital_text');
  return {
    index,
    width: 0,
    height: 0,
    disposition: text ? 'text_extracted' : 'unreadable',
    method: text ? 'digital_text' : 'none',
    text,
    blocks,
    tables,
    figures,
    rasterImages: figures.filter(({ imageDigest }) => imageDigest).length,
    ocr: null,
    warnings: [...warnings].sort(),
  };
}

/** Counts the visible characters of every text run directly from the markup,
 * independently of the structural reader, so lost text is detectable.
 * A document using another prefix counts zero and is rejected, not misread.
 */
function countSourceCharacters(markup: string) {
  let total = 0;
  for (const match of markup.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)) {
    const decoded = match[1]!.replace(/&([^;]+);/g, (_, entity: string) => {
      if (!entity.startsWith('#')) return '&';
      const hex = entity[1]?.toLowerCase() === 'x';
      return String.fromCodePoint(
        Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10),
      );
    });
    total += visible(decoded);
  }
  return total;
}

/** Page furniture is not body content, but its presence is reported. */
function hasHeaderOrFooterText(document: OoxmlPackage) {
  return document.names.some(
    (name) =>
      /^word\/(?:header|footer)\d*\.xml$/.test(name) &&
      textRuns(parseXml(document.read(name))).some((run) => run.text.trim()),
  );
}

/** Structure-preserving Word extraction into the canonical contract.
 *
 * Accepts bytes only. Word files store no page count, so units are level-1
 * sections and completeness is established by text accounting: every visible
 * character in the body must reach a unit or be deliberately excluded with a
 * warning, otherwise extraction fails. Coordinates are null because the
 * format contains none. Images are identified by digest, not interpreted.
 */
export function extractDocxDocument(bytes: Uint8Array): DocumentExtraction {
  const started = performance.now();
  const source = Buffer.from(bytes);
  const document = openOoxmlPackage(source);
  if (
    !document.has('[Content_Types].xml') ||
    !document.has('word/document.xml')
  ) {
    fail('missing document part');
  }
  if (document.names.some((name) => name.endsWith('vbaproject.bin'))) {
    fail('macros');
  }
  const part = document.read('word/document.xml');
  const body = child(parseXml(part), 'body') ?? fail('missing body');
  const reader = new BodyReader(document);
  const units = splitSections(reader.items(body)).map((section, index) =>
    buildUnit(section, index + 1),
  );
  const first = units[0] ?? fail('no content');
  const extracted = units.reduce((sum, unit) => sum + visible(unit.text), 0);
  if (
    extracted - reader.added + reader.excluded !==
    countSourceCharacters(part.toString('utf8'))
  ) {
    fail('text accounting mismatch');
  }
  if (hasHeaderOrFooterText(document)) {
    first.warnings = [...first.warnings, 'header_footer_omitted'].sort();
  }
  return buildDocumentExtraction(
    {
      sourceDigest: sha256(source),
      mediaType: DOCX_MEDIA_TYPE,
      byteLength: source.length,
      inventory: {
        unitKind: 'section',
        expectedUnits: units.length,
        method: 'ooxml-text-accounting',
      },
    },
    {
      name: 'becomuna-docx',
      version: ENGINE_REVISION,
      profile: 'docx-structure/v1',
      capabilities: { layout: true, tables: true, figures: true, ocr: false },
    },
    units,
    {
      durationMs: Math.round(performance.now() - started),
      ocrUnits: 0,
      engineInvocations: 1,
    },
  );
}
