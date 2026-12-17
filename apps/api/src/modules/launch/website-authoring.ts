import { ApiError } from '../../foundation/errors.js';
import type { BriefField } from './workspace-contracts.js';
import {
  briefFields,
  generationReadiness,
  type WorkstreamKey,
} from './workspace-contracts.js';

function bounded(value: unknown, maximum: number, label: string): string {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    [...value.trim()].length > maximum ||
    !value.isWellFormed() ||
    value.includes('\0')
  ) {
    throw new ApiError(
      400,
      'invalid_request',
      label + ' must contain 1–' + maximum + ' characters.',
    );
  }
  return value.trim();
}

export function isVersionedWebsiteTemplate(contract: Record<string, unknown>) {
  return contract['kind'] === 'becomuna-website-pack/v1';
}

export function buildVersionedBrand(values: Readonly<Record<string, unknown>>) {
  const color = (name: string) => {
    const result = bounded(values[name], 7, name);
    if (!/^#[0-9a-f]{6}$/i.test(result)) {
      throw new ApiError(
        400,
        'invalid_request',
        'Enter a six-digit hexadecimal ' + name + ' color.',
      );
    }
    return result.toLowerCase();
  };
  const font = values['font'];
  if (font !== 'serif' && font !== 'sans') {
    throw new ApiError(400, 'invalid_request', 'Select a font.');
  }
  const brand = {
    primary: color('primary'),
    surface: color('surface'),
    ink: color('ink'),
    font,
  };
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((index) => {
      const c = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  for (const foreground of [brand.ink, brand.primary]) {
    const colors = [luminance(foreground), luminance(brand.surface)];
    if ((Math.max(...colors) + 0.05) / (Math.min(...colors) + 0.05) < 4.5) {
      throw new ApiError(
        400,
        'invalid_request',
        'Text and primary color must contrast with the surface by at least 4.5:1.',
      );
    }
  }
  return brand;
}

function knownText(fields: Record<string, BriefField>, path: string): string {
  const entry = fields[path];
  if (!entry || entry.state !== 'known' || typeof entry.value !== 'string') {
    throw new ApiError(
      422,
      'brief_incomplete',
      'Brief field ' + path + ' must be known before website compilation.',
    );
  }
  return entry.value;
}

function knownTextList(fields: Record<string, BriefField>, path: string) {
  const entry = fields[path];
  if (!entry || entry.state !== 'known') return [] as string[];
  if (!Array.isArray(entry.value)) {
    throw new ApiError(
      422,
      'invalid_precondition',
      'Brief field ' + path + ' must be a text list.',
    );
  }
  return entry.value.map((item) => String(item));
}

/** Map persisted website_brand brief fields to the versioned public definition compiler. */
export function mapWebsiteBrandBriefToAuthoring(
  fields: Record<string, BriefField>,
) {
  const summary = fields['hero.summary'];
  const contactParts = [
    knownText(fields, 'contact.callToAction'),
    fields['community.story']?.state === 'known' &&
    typeof fields['community.story']?.value === 'string'
      ? fields['community.story'].value
      : '',
  ].filter(Boolean);
  return {
    identity: knownText(fields, 'institution.name'),
    headline: knownText(fields, 'hero.headline'),
    summary:
      summary?.state === 'known' && typeof summary.value === 'string'
        ? summary.value
        : '',
    about: knownText(fields, 'about.summary'),
    audience: knownText(fields, 'audience.primary'),
    contact: contactParts.join('\n\n'),
    programs: knownTextList(fields, 'programs.featured').join('\n'),
  };
}

export function assertWebsiteBrandReady(
  fields: Record<string, BriefField>,
  decidedPaths: readonly string[],
) {
  const readiness = generationReadiness('website_brand', fields, decidedPaths);
  if (!readiness.ready) {
    const entries: [string, string[]][] = [
      ...readiness.missing.map((path): [string, string[]] => [
        path,
        ['is required'],
      ]),
      ...readiness.unresolved.map((path): [string, string[]] => [
        path,
        ['is unresolved'],
      ]),
      ...readiness.undecided.map((path): [string, string[]] => [
        path,
        ['needs a decision'],
      ]),
    ];
    throw new ApiError(
      422,
      'brief_incomplete',
      'The website & brand brief is not ready for compilation.',
      { fields: Object.fromEntries(entries) },
    );
  }
}

function readWebsiteAuthoring(
  values: Readonly<Record<string, unknown>>,
  websiteId: string,
) {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(websiteId)) {
    throw new ApiError(400, 'invalid_request', 'Website reference is invalid.');
  }
  const name = bounded(values['identity'], 160, 'Institution name');
  const headline = bounded(values['headline'], 200, 'Headline');
  const summary = bounded(values['summary'], 5000, 'Introduction');
  const about = bounded(values['about'], 5000, 'About');
  const audience = bounded(values['audience'], 5000, 'Audience');
  const contact = bounded(values['contact'], 5000, 'Public contact');
  const programText = values['programs'];
  if (typeof programText !== 'string') {
    throw new ApiError(400, 'invalid_request', 'Invalid program list.');
  }
  const programs = programText
    .split('\n')
    .map((item) => item.trim())
    .filter(Boolean);
  if (programs.length > 30 || new Set(programs).size !== programs.length) {
    throw new ApiError(
      400,
      'invalid_request',
      'Enter up to 30 unique planned program names.',
    );
  }
  return { name, headline, summary, about, audience, contact, programs };
}

export function buildVersionedWebsite(
  values: Readonly<Record<string, unknown>>,
  contract: Record<string, unknown>,
  websiteId: string,
) {
  if (!isVersionedWebsiteTemplate(contract)) {
    throw new ApiError(
      400,
      'invalid_request',
      'Select an installed versioned template.',
    );
  }
  const pack = contract['pack'];
  if (!pack || typeof pack !== 'object' || Array.isArray(pack)) {
    throw new ApiError(
      422,
      'invalid_precondition',
      'Template contract unavailable.',
    );
  }
  const patterns = (pack as Record<string, unknown>)['patterns'];
  if (!Array.isArray(patterns) || !patterns.includes('home')) {
    throw new ApiError(
      422,
      'invalid_precondition',
      'Template does not support a home page.',
    );
  }
  const { name, headline, summary, about, audience, contact, programs } =
    readWebsiteAuthoring(values, websiteId);
  if (programs.length && !patterns.includes('collection')) {
    throw new ApiError(
      422,
      'invalid_precondition',
      'Template does not support a program collection.',
    );
  }
  const content = [
    { id: 'intro', title: headline, body: summary, items: [] },
    { id: 'about', title: 'About', body: about, items: [] },
    { id: 'audience', title: 'Who we serve', body: audience, items: [] },
    { id: 'contact', title: 'Contact', body: contact, items: [] },
  ];
  const pages = [
    {
      id: 'home',
      slug: '/',
      parent: null as string | null,
      title: name,
      pattern: 'home',
      sections: [
        { kind: 'hero', ref: 'intro' },
        { kind: 'text', ref: 'about' },
        { kind: 'text', ref: 'audience' },
        { kind: 'text', ref: 'contact' },
      ],
    },
  ];
  const navigation = ['home'];
  if (programs.length) {
    const items = programs.map((title) => ({
      title: bounded(title, 200, 'Program name'),
      body: 'Details to be confirmed.',
      page: null,
    }));
    const programContent = {
      id: 'programs',
      title: 'Planned programs',
      body: 'Program details and availability have not been confirmed.',
      items,
    };
    return {
      website: {
        id: 'site-' + websiteId.toLowerCase(),
        name,
        home: 'home',
        pages: [
          ...pages,
          {
            id: 'offerings',
            slug: '/programs',
            parent: 'home',
            title: 'Planned programs',
            pattern: 'collection',
            sections: [{ kind: 'collection', ref: 'programs' }],
          },
        ],
        navigation: [...navigation, 'offerings'],
      },
      content: [...content, programContent],
    };
  }
  return {
    website: {
      id: 'site-' + websiteId.toLowerCase(),
      name,
      home: 'home',
      pages,
      navigation,
    },
    content,
  };
}

export function compileWebsiteRevisionFromBrief(
  workstream: WorkstreamKey,
  briefFieldsSnapshot: Record<string, BriefField>,
  decidedPaths: readonly string[],
  contract: Record<string, unknown>,
  websiteId: string,
) {
  if (workstream !== 'website_brand') {
    throw new ApiError(
      400,
      'invalid_request',
      'Only the website & brand brief can compile a website revision.',
    );
  }
  assertWebsiteBrandReady(briefFieldsSnapshot, decidedPaths);
  const authoring = mapWebsiteBrandBriefToAuthoring(briefFieldsSnapshot);
  if (!authoring.summary.trim()) {
    authoring.summary = authoring.about.slice(0, 500);
  }
  return buildVersionedWebsite(authoring, contract, websiteId);
}

/**
 * Candidate projection for the Website Templates reference contract. It is
 * not an installation, publishing, or compatibility decision. The caller
 * must obtain patterns from a verified executable bundle, never tenant JSON.
 * Existing v1 revisions retain their exact compiler and renderer.
 */
export function compileReferenceWebsiteCandidate(
  workstream: WorkstreamKey,
  fields: Record<string, BriefField>,
  decidedPaths: readonly string[],
  patterns: Readonly<Record<string, unknown>>,
  websiteId: string,
  brandValues: Readonly<Record<string, unknown>>,
) {
  if (workstream !== 'website_brand') {
    throw new ApiError(
      400,
      'invalid_request',
      'Only the website & brand brief can compile a website revision.',
    );
  }
  assertWebsiteBrandReady(fields, decidedPaths);
  const authoring = mapWebsiteBrandBriefToAuthoring(fields);
  if (!authoring.summary.trim()) {
    authoring.summary = authoring.about.slice(0, 500);
  }
  const { name, headline, summary, about, audience, contact, programs } =
    readWebsiteAuthoring(authoring, websiteId);
  const brand = buildVersionedBrand(brandValues);
  const id = 'site-' + websiteId.toLowerCase();
  const required = ['home', 'editorial', 'collection'];
  for (const intent of required) {
    const composition = patterns[intent];
    if (
      !Object.hasOwn(patterns, intent) ||
      typeof composition !== 'string' ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(composition)
    ) {
      throw new ApiError(
        422,
        'invalid_precondition',
        'Reference template lacks composition for ' + intent + '.',
      );
    }
  }
  // Editorial pages preserve the confirmed text. Do not use the reference
  // contact/form components: they still contain synthetic contact details.
  const items = [
    { id: 'intro', kind: 'article', title: headline, summary },
    {
      id: 'about',
      kind: 'article',
      title: 'About',
      summary: about,
      body: [about, audience],
    },
    {
      id: 'contact',
      kind: 'article',
      title: 'Contact',
      summary: contact,
      body: [contact],
    },
    ...programs.map((title, index) => ({
      id: 'program-' + (index + 1),
      kind: 'program',
      title: bounded(title, 200, 'Program name'),
      summary: 'Details to be confirmed.',
    })),
  ];
  const pages: {
    id: string;
    intent: string;
    title: string;
    items: string[];
    offerings?: 'open-registration';
  }[] = [
    {
      id: 'home',
      intent: 'home',
      title: headline,
      items: ['intro'],
    },
    {
      id: 'about',
      intent: 'editorial',
      title: 'About',
      items: ['about'],
    },
    {
      id: 'contact',
      intent: 'editorial',
      title: 'Contact',
      items: ['contact'],
    },
  ];
  // Live open-registration offerings are merged into this page at public
  // delivery, ahead of the brief's planned programs.
  pages.splice(2, 0, {
    id: 'programs',
    intent: 'collection',
    title: 'Programs',
    items: programs.map((_, index) => 'program-' + (index + 1)),
    offerings: 'open-registration',
  });
  return {
    website: {
      format: 'website-templates-website/v1',
      id,
      version: '1.0.0',
      name,
      notice: 'Program details and availability must be confirmed.',
      items,
      pages,
      nav: pages.map((page) => ({ id: page.id })),
    },
    brand: {
      format: 'website-templates-brand/v1',
      id: id + '-brand',
      version: '1.0.0',
      typography: brand.font === 'serif' ? 'formal-serif' : 'neutral-sans',
      colors: { ink: brand.ink, canvas: brand.surface, accent: brand.primary },
    },
  };
}

/** Exported for contract tests; not a second brief model. */
export const websiteBrandBriefPaths = Object.keys(briefFields.website_brand);
