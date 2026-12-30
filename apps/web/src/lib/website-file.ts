import { designPackKind, studioPages } from './website-studio.js';

/**
 * A complete website and its brand, prepared outside the studio as Website
 * Templates files. The studio writes five pages; these may have any the
 * renderer accepts. Only the file's kind is checked here: the renderer the API
 * pins decides whether the website can be drawn.
 */
export const websiteFileFormat = 'website-templates-website/v1';
export const brandFileFormat = 'website-templates-brand/v1';
export const websiteFileMaximumBytes = 512 * 1024;

type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  !!value && typeof value === 'object' && !Array.isArray(value);

function parse(source: string, format: string, kind: string): JsonRecord {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new Error(`This ${kind} file is not valid JSON.`);
  }
  if (!isRecord(value) || value['format'] !== format) {
    throw new Error(`Choose a ${kind} file in the ${format} format.`);
  }
  return value;
}

export function parseWebsiteFile(source: string) {
  const website = parse(source, websiteFileFormat, 'website');
  const name = website['name'];
  if (typeof name !== 'string' || !name.trim()) {
    throw new Error('This website file has no name.');
  }
  if (!Array.isArray(website['pages']) || !website['pages'].length) {
    throw new Error('This website file has no pages.');
  }
  return {
    name: name.trim(),
    pageCount: website['pages'].length,
    notice: typeof website['notice'] === 'string' ? website['notice'] : '',
    content: { website },
  };
}

export const parseBrandFile = (source: string) =>
  parse(source, brandFileFormat, 'brand');

/**
 * Whether a saved design-pack revision holds more than the studio can edit:
 * a page it does not write, or a menu with levels. Opening one in the studio
 * would show, and on saving keep, only part of it.
 */
export function beyondStudio(revision: {
  content: JsonRecord;
  templateContract?: JsonRecord;
}): boolean {
  const kind = revision.templateContract?.['kind'];
  if (kind !== undefined && kind !== designPackKind) return false;
  const website = revision.content['website'];
  if (!isRecord(website) || !Array.isArray(website['pages'])) return false;
  const studio = new Set<string>(studioPages.map((page) => page.id));
  const nav: unknown[] = Array.isArray(website['nav']) ? website['nav'] : [];
  return (
    website['pages'].some(
      (page) => !isRecord(page) || !studio.has(String(page['id'])),
    ) ||
    nav.some((entry) => isRecord(entry) && Array.isArray(entry['children']))
  );
}
