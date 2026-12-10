import { semanticDigest } from '../../foundation/semantic-identity.js';
import { assertExtractionIdentity, type Extraction } from './extraction.js';

export interface ExpectedReference {
  id: string;
  aliases: readonly string[];
}

type ReferenceKind =
  'citation' | 'malformed_citation' | 'named_entity' | 'attribution';

type ReferenceOccurrence = {
  id: string;
  kind: ReferenceKind;
  original: string;
  normalized: string;
  locator: {
    sourceDigest: string;
    extractionDigest: string;
    path: string;
    start: number;
    end: number;
  };
  expectedIds: string[];
  disposition: 'unresolved';
};

function normalize(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** A bounded lexical inventory, not semantic or authority verification.
 * Expected aliases must come from a trusted source inventory, not a model.
 * Original passages and ambiguous attribution are never rewritten. */
export function inventoryReferences(
  input: Extraction,
  expected: readonly ExpectedReference[] = [],
) {
  const extraction = assertExtractionIdentity(input);
  if (expected.length > 50) throw new Error('Reference inventory limit');
  const expectedIds = new Set<string>();
  const aliases = new Map<string, { text: string; ids: string[] }>();
  for (const item of expected) {
    if (
      !/^[A-Za-z0-9_-]{1,128}$/.test(item.id) ||
      expectedIds.has(item.id) ||
      item.aliases.length < 1 ||
      item.aliases.length > 5
    ) {
      throw new Error('Invalid expected reference');
    }
    expectedIds.add(item.id);
    for (const alias of item.aliases) {
      if (
        alias !== alias.trim() ||
        alias.length > 80 ||
        !alias.trim() ||
        /[\r\n\f]/.test(alias)
      ) {
        throw new Error('Invalid reference alias');
      }
      const key = alias.toLowerCase();
      const entry = aliases.get(key);
      if (entry?.ids.includes(item.id)) {
        throw new Error('Duplicate reference alias');
      }
      if (entry) entry.ids.push(item.id);
      else aliases.set(key, { text: alias, ids: [item.id] });
    }
  }
  const patterns = [...aliases.values()].map(({ text, ids }) => ({
    ids: [...ids].sort(),
    pattern: new RegExp(
      '(?<![\\p{L}\\p{N}_])' +
        text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
        '(?![\\p{L}\\p{N}_])',
      'giu',
    ),
  }));
  const occurrences: ReferenceOccurrence[] = [];
  const found = new Set<string>();
  for (const section of extraction.sections) {
    const raw = extraction.raw.slice(section.start, section.end);
    const add = (
      match: RegExpMatchArray,
      kind: ReferenceKind,
      ids: string[] = [],
    ) => {
      if (occurrences.length >= 10_000) {
        throw new Error('Reference occurrence limit');
      }
      const original = match[0];
      const start = section.start + (match.index ?? 0);
      const locator = {
        sourceDigest: extraction.sourceDigest,
        extractionDigest: extraction.digest,
        path: section.path,
        start,
        end: start + original.length,
      };
      const content = {
        kind,
        original,
        normalized: normalize(original),
        locator,
        expectedIds: ids,
        disposition: 'unresolved' as const,
      };
      occurrences.push({
        ...content,
        id: semanticDigest(
          'reference-occurrence/v1',
          [extraction.digest],
          content,
        ),
      });
      if (ids.length === 1 && ids[0]) found.add(ids[0]);
    };
    for (const match of raw.matchAll(
      /\[[^[\]\r\n]*(?:\]|(?=\[|\r|\n|$))|\]/g,
    )) {
      const value = match[0];
      add(
        match,
        value.startsWith('[') &&
          value.endsWith(']') &&
          value.slice(1, -1).trim() &&
          value.length <= 162
          ? 'citation'
          : 'malformed_citation',
      );
    }
    for (const match of raw.matchAll(
      /\b(?:compiled|authored|written|edited|translated) by\b[^\r\n]{0,160}/gi,
    )) {
      add(match, 'attribution');
    }
    for (const { pattern, ids } of patterns) {
      for (const match of raw.matchAll(pattern))
        add(match, 'named_entity', ids);
    }
  }
  occurrences.sort(
    (a, b) => a.locator.start - b.locator.start || a.id.localeCompare(b.id),
  );
  const groups = new Map<string, string[]>();
  for (const item of occurrences) {
    if (item.kind !== 'citation') continue;
    const group = groups.get(item.normalized) ?? [];
    group.push(item.id);
    groups.set(item.normalized, group);
  }
  const content = {
    extractionDigest: extraction.digest,
    expected: expected.map(({ id, aliases }) => ({
      id,
      aliases: [...aliases],
    })),
    occurrences,
    repeatedCitations: [...groups.entries()]
      .filter(([, ids]) => ids.length > 1)
      .map(([normalized, occurrenceIds]) => ({ normalized, occurrenceIds })),
    missingExpectedIds: [...expectedIds].filter((id) => !found.has(id)).sort(),
    semanticReferenceCoverageVerified: false as const,
  };
  return {
    ...content,
    digest: semanticDigest(
      'reference-inventory/v1',
      [extraction.digest],
      content,
    ),
  };
}

/** Proposed correction is linked to original evidence, never applied in place. */
export function proposeReferenceCorrection(
  inventory: ReturnType<typeof inventoryReferences>,
  occurrenceId: string,
  proposed: string,
  rationale: string,
) {
  const occurrence = inventory.occurrences.find(
    ({ id }) => id === occurrenceId,
  );
  if (
    !occurrence ||
    !proposed.trim() ||
    !rationale.trim() ||
    proposed.length > 500 ||
    rationale.length > 2000
  ) {
    throw new Error('Invalid reference correction');
  }
  const content = {
    occurrenceId,
    original: occurrence.original,
    proposed,
    rationale,
    disposition: 'requires_independent_review' as const,
  };
  return {
    ...content,
    digest: semanticDigest(
      'reference-correction/v1',
      [inventory.digest],
      content,
    ),
  };
}
