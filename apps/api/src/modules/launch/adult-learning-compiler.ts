/**
 * Adult Learning v2 authoring contract. Pure, provider-independent compilation.
 * Asset identifiers are declarations, not proof of ownership or publication rights.
 */
import { createHash } from 'node:crypto';

type JsonRecord = Record<string, unknown>;

function record(
  value: unknown,
  keys: readonly string[],
  path: string,
): JsonRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`Invalid object: ${path}`);
  }
  const result = value as JsonRecord;
  if (Object.keys(result).some((key) => !keys.includes(key))) {
    throw new Error(`Unknown property: ${path}`);
  }
  return result;
}

function text(value: unknown, max: number, path: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new Error(`Invalid text: ${path}`);
  }
  return value;
}

function list<T>(
  value: unknown,
  max: number,
  parse: (item: unknown) => T,
): T[] {
  if (!Array.isArray(value) || value.length > max) {
    throw new Error('Invalid list');
  }
  return value.map(parse);
}

function color(value: unknown): string {
  const result = text(value, 7, 'color');
  if (!/^#[0-9a-f]{6}$/i.test(result)) throw new Error('Invalid color');
  return result.toUpperCase();
}

function choice<T extends string>(value: unknown, choices: readonly T[]): T {
  const match = choices.find((item) => item === value);
  if (!match) throw new Error('Unsupported variant');
  return match;
}

function identifier(value: unknown): string {
  const result = text(value, 36, 'asset identifier');
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(result)
  ) {
    throw new Error('Invalid identifier');
  }
  return result.toLowerCase();
}

function media(value: unknown) {
  const item = record(value, ['assetId', 'sha256', 'purpose', 'alt'], 'media');
  const sha256 = text(item['sha256'], 64, 'sha256');
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error('Invalid digest');
  return {
    assetId: identifier(item['assetId']),
    sha256,
    purpose: choice(item['purpose'], ['hero', 'social'] as const),
    alt: text(item['alt'], 300, 'alt'),
  };
}

function program(value: unknown) {
  const item = record(
    value,
    ['slug', 'title', 'description', 'audience', 'impact', 'icon'],
    'program',
  );
  const slug = text(item['slug'], 80, 'slug');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error('Invalid slug');
  return {
    slug,
    title: text(item['title'], 120, 'title'),
    description: text(item['description'], 1500, 'description'),
    audience: text(item['audience'], 300, 'audience'),
    impact: text(item['impact'], 500, 'impact'),
    icon: choice(item['icon'], ['book', 'computer', 'community', 'briefcase'] as const),
  };
}

export function compileAdultLearningWebsite(input: unknown) {
  const wip = record(
    input,
    ['schemaVersion', 'specification', 'sourceReferences', 'openQuestions', 'creativeDirection'],
    'wip',
  );
  if (wip['schemaVersion'] !== 'website-1.0') throw new Error('Unsupported WIP version');
  const spec = record(
    wip['specification'],
    ['template', 'name', 'audience', 'headline', 'about', 'brand', 'programs', 'media', 'community'],
    'specification',
  );
  if (spec['template'] !== 'adult-learning') throw new Error('Unsupported template');
  const brand = record(spec['brand'], ['primaryColor', 'secondaryColor', 'font'], 'brand');
  const programs = list(spec['programs'], 40, program);
  const assets = list(spec['media'], 2, media);
  if (new Set(programs.map((item) => item.slug)).size !== programs.length) {
    throw new Error('Duplicate program slug');
  }
  if (new Set(assets.map((item) => item.purpose)).size !== assets.length) {
    throw new Error('Duplicate media purpose');
  }
  // Private authoring context is validated but never copied into public content.
  list(wip['sourceReferences'], 100, (item) => text(item, 300, 'source reference'));
  list(wip['openQuestions'], 40, (item) => text(item, 500, 'question'));
  text(wip['creativeDirection'], 2000, 'creative direction');
  const name = text(spec['name'], 160, 'name');
  const audience = text(spec['audience'], 300, 'audience');
  const headline = text(spec['headline'], 180, 'headline');
  const about = text(spec['about'], 2000, 'about');
  const community = spec['community'] === undefined ? [] :
    list(spec['community'], 12, (item) => text(item, 500, 'community'));
  const definition = {
    template: 'adult-learning' as const,
    renderVersion: 2 as const,
    brandTokens: {
      primaryColor: color(brand['primaryColor']),
      secondaryColor: color(brand['secondaryColor']),
      font: choice(brand['font'], ['editorial', 'humanist'] as const),
    },
    content: {
      identity: name,
      about,
      audiences: [audience],
      programs: programs.map((item) => item.title),
      adultLearning: {
        headline,
        programs,
        community,
        metadata: { title: name, description: headline },
      },
    },
    assets,
  };
  return {
    ...definition,
    definitionSha256: createHash('sha256')
      .update(JSON.stringify(definition))
      .digest('hex'),
    // Never infer authorization from a valid draft, even with declared media.
    requiresPublicationReview: true as const,
  };
}
