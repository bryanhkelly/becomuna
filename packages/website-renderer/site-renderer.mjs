import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';
import { join } from 'node:path';
import { canonicalJson, exactRecord, sha256 } from './identity.mjs';
import { verifyReferenceBundle } from './verify-reference-bundle.mjs';

/**
 * Canonical composition renderer (contract becomuna-website-pack/v2).
 *
 * The executable modules, governed compositions, component vocabulary and
 * design packs live in ./bundle, imported byte-for-byte from the
 * website-templates reference release 1.16.0 and pinned by the manifest
 * digest below. Becomuna owns this copy; this adapter owns the production
 * delivery boundary: strict tenant input, no scripts or remote resources,
 * one sandboxed embedded document, and fail-closed handling of reference
 * demonstration behavior that has no operational binding.
 *
 * Live public offerings are delivery input, not snapshot content: the API
 * passes the current listPublicWebsiteOfferings response at render time and
 * the pinned bundle binding turns it into governed offers on pages marked
 * `offerings: 'open-registration'`. Tenant content can never author an offer
 * or an external link.
 */
export const installedSiteKind = 'becomuna-website-pack/v2';
export const siteRendererVersion = '1.16.0';
export const bundleManifestPath =
  'releases/candidate/reference-1.16.0/manifest.json';
export const bundleManifestSha256 =
  '6c2c37eb46eb1c7e17e0155fd171b12a2525c02234313d9f8aaa5604eea4415e';
/** Upstream website-templates commit the bundle bytes were imported from. */
export const bundleSourceRevision = '136004abd40d73dac6a9a5d7161ecd9b95c68056';
export const bundleReleaseId = 'website-templates-reference';
export const bundleRoot = fileURLToPath(new URL('./bundle/', import.meta.url));

// Verify every bundle byte before importing any executable bundle code. A
// failure disables only v2 rendering (fail closed); the API still starts.
let runtime = null;
let runtimeError = null;
try {
  const verified = verifyReferenceBundle(
    bundleRoot,
    bundleManifestPath,
    bundleManifestSha256,
  );
  const load = (path) => import(pathToFileURL(join(bundleRoot, path)).href);
  const [
    registryModule,
    renderModule,
    treeModule,
    limitsModule,
    tokensModule,
    presentationModule,
    componentsModule,
    responsiveModule,
    utilModule,
    websiteModule,
    brandModule,
    contractModule,
    validateRegistryModule,
    offeringsModule,
  ] = await Promise.all(
    [
      'registry.mjs',
      'render.mjs',
      'render-tree.mjs',
      'limits.mjs',
      'tokens.mjs',
      'presentation.mjs',
      'render-components.mjs',
      'responsive.mjs',
      'util.mjs',
      'validate-website.mjs',
      'brand-colors.mjs',
      'component-contract.mjs',
      'validate-registry.mjs',
      'becomuna-offerings.mjs',
    ].map((name) => load('reference/' + name)),
  );
  const registry = registryModule.loadReferenceRegistry(bundleRoot);
  const validation = validateRegistryModule.validateReferenceRegistry(registry);
  if (validation.status !== 'passed') {
    throw new Error('Pinned composition registry is invalid');
  }
  const contract = JSON.parse(
    readFileSync(join(bundleRoot, 'contracts/reference-contract.json'), 'utf8'),
  );
  if (
    verified.manifest.rendererVersion !== siteRendererVersion ||
    contract.renderer.version !== siteRendererVersion
  ) {
    throw new Error('Pinned composition renderer version mismatch');
  }
  runtime = {
    registry,
    contractVersion: contract.version,
    compositionForPage: renderModule.compositionForPage,
    renderRegions: treeModule.renderRegions,
    hasContentHeading: treeModule.hasContentHeading,
    createBudget: limitsModule.createBudget,
    cssVariables: tokensModule.cssVariables,
    baseCss: tokensModule.baseCss,
    presentationCss: presentationModule.presentationCss,
    presentationClasses: presentationModule.presentationClasses,
    validatePresentation: presentationModule.validatePresentation,
    componentStyles: componentsModule.componentStyles,
    responsiveCss: responsiveModule.responsiveCss,
    escapeHtml: utilModule.escapeHtml,
    requireWebsiteSpec: websiteModule.requireWebsiteSpec,
    brandColors: brandModule.brandColors,
    assertComponentNode: contractModule.assertComponentNode,
    assertRegion: contractModule.assertRegion,
    bindPublicOfferings: offeringsModule.bindPublicOfferings,
    applicationOrigin: offeringsModule.applicationOrigin,
  };
} catch (error) {
  runtimeError = error;
}

function requireRuntime() {
  if (!runtime) {
    throw new Error('Composition renderer unavailable', {
      cause: runtimeError,
    });
  }
  return runtime;
}

/** Exact bytes, never a mutable version label, identify the renderer. */
export function siteRendererIdentity() {
  const bytes = (name) => readFileSync(new URL('./' + name, import.meta.url));
  return {
    version: siteRendererVersion,
    bundleManifestSha256,
    adapterSha256: sha256(bytes('site-renderer.mjs')),
    verifierSha256: sha256(bytes('verify-reference-bundle.mjs')),
    identitySha256: sha256(bytes('identity.mjs')),
  };
}

const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const semver = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
const hex = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const isPlain = (value) =>
  value !== null &&
  typeof value === 'object' &&
  Object.getPrototypeOf(value) === Object.prototype;
const isText = (value, max = 8192) =>
  typeof value === 'string' &&
  value.trim().length > 0 &&
  value.length <= max &&
  value.isWellFormed() &&
  !value.includes('\0');

function allowedKeys(value, keys, label) {
  if (!isPlain(value)) throw new Error('Invalid ' + label);
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) throw new Error('Unknown ' + label + ' field');
  }
}

/**
 * Components whose reference behavior is a local demonstration (practice
 * form, client-side search, sample schedule). They have no canonical
 * operational binding yet, so a tenant site using them fails closed rather
 * than publishing a non-functional or synthetic action.
 */
export const unboundOperationalComponents = Object.freeze([
  'form-block',
  'search',
  'schedule',
]);

/**
 * Reference fallback copy emitted when optional content is absent. A public
 * tenant document must never present demonstration text as its own.
 */
const demonstrationCopy = Object.freeze([
  'Synthetic demonstration content.',
  'Illustrative invitation with a single clear action.',
  'Illustrative community outcome',
  'Synthetic comparison column.',
  'Demonstration question',
  'Synthetic FAQ content.',
  'Demonstration multimedia',
  'Sample timing',
  'Practice-focused',
  'Practice an inquiry',
  'synthetic site content',
  'Sample schedule only',
  'nothing is sent or saved',
  'Frequently asked questions layout.',
  'Resource index layout.',
]);

const packKeys = [
  'format',
  'id',
  'version',
  'displayName',
  'principle',
  'origin',
  'patterns',
  'contractVersion',
  'recommendationMetadata',
  'presentation',
];

/** A design pack from the pinned release; presentation is governed only. */
export function validateSitePack(pack) {
  const rt = requireRuntime();
  allowedKeys(pack, packKeys, 'design pack');
  if (
    pack.format !== 'website-templates-pack/v1' ||
    !slug.test(pack.id ?? '') ||
    !semver.test(pack.version ?? '') ||
    pack.contractVersion !== rt.contractVersion ||
    !isText(pack.displayName, 120) ||
    rt.validatePresentation(pack.presentation).length ||
    !isPlain(pack.patterns) ||
    Object.keys(pack.patterns).length < 1 ||
    Object.keys(pack.patterns).length > 64
  ) {
    throw new Error('Invalid design pack');
  }
  for (const key of ['principle', 'origin']) {
    if (pack[key] !== undefined && !isText(pack[key], 240)) {
      throw new Error('Invalid design pack');
    }
  }
  if (
    pack.recommendationMetadata !== undefined &&
    (!isPlain(pack.recommendationMetadata) ||
      canonicalJson(pack.recommendationMetadata).length > 8192)
  ) {
    throw new Error('Invalid design pack recommendation metadata');
  }
  for (const [intent, compositionId] of Object.entries(pack.patterns)) {
    if (
      !slug.test(intent) ||
      typeof compositionId !== 'string' ||
      !rt.registry.index.compositions.get(compositionId)?.regions?.length
    ) {
      throw new Error('Design pack references an unknown composition');
    }
  }
}

const brandColorKeys = ['ink', 'canvas', 'accent', 'muted', 'line'];

export function validateSiteBrand(brand) {
  const rt = requireRuntime();
  allowedKeys(
    brand,
    ['format', 'id', 'version', 'typography', 'colors'],
    'brand',
  );
  allowedKeys(brand.colors, brandColorKeys, 'brand colors');
  if (
    brand.format !== 'website-templates-brand/v1' ||
    !slug.test(brand.id ?? '') ||
    !semver.test(brand.version ?? '') ||
    (brand.typography !== undefined &&
      ![
        'formal-serif',
        'neutral-sans',
        'humanist-sans',
        'expressive-display',
        'editorial-serif',
        'professional-sans',
      ].includes(brand.typography)) ||
    !Object.values(brand.colors).every((value) => hex.test(value ?? ''))
  ) {
    throw new Error('Invalid brand');
  }
  // Derives accessible functional colors; rejects malformed values.
  rt.brandColors(brand);
}

const websiteKeys = [
  'format',
  'id',
  'version',
  'name',
  'notice',
  'brandConcept',
  'tagline',
  'items',
  'pages',
  'nav',
];
const pageKeys = [
  'id',
  'title',
  'intent',
  'compositionId',
  'description',
  'query',
  'items',
  'facts',
  'questions',
  'media',
  'offerings',
];
/** The only page binding: append live open-registration offerings. */
export const offeringsBinding = 'open-registration';
const itemKeys = [
  'id',
  'kind',
  'title',
  'summary',
  'body',
  'durationMinutes',
  'person',
];

/** Public website information architecture and content; strict and bounded. */
export function validateSiteWebsite(website) {
  const rt = requireRuntime();
  allowedKeys(website, websiteKeys, 'website');
  if (
    website.format !== 'website-templates-website/v1' ||
    !semver.test(website.version ?? '') ||
    !isText(website.name, 200) ||
    !isText(website.notice, 1000)
  ) {
    throw new Error('Invalid website');
  }
  rt.requireWebsiteSpec(website);
  const items = new Set((website.items ?? []).map((item) => item.id));
  for (const item of website.items ?? []) {
    allowedKeys(item, itemKeys, 'website item');
    if (item.person !== undefined && !items.has(item.person)) {
      throw new Error('Unresolved item person');
    }
  }
  for (const page of website.pages) {
    allowedKeys(page, pageKeys, 'page');
    if (page.offerings !== undefined && page.offerings !== offeringsBinding) {
      throw new Error('Invalid page offerings binding');
    }
  }
  if (!website.pages.some((page) => page.id === 'home')) {
    throw new Error('Website requires a home page');
  }
  const walk = (nodes) => {
    for (const node of nodes) {
      allowedKeys(node, ['id', 'children'], 'navigation');
      walk(node.children ?? []);
    }
  };
  walk(website.nav ?? []);
}

function assertBoundComponents(regions, rt, seen = new Set()) {
  const visitNodes = (nodes) => {
    for (const node of nodes ?? []) {
      rt.assertComponentNode(node);
      if (unboundOperationalComponents.includes(node.component)) {
        throw new Error(
          'Component requires an operational binding: ' + node.component,
        );
      }
      if (node.component === 'composition-ref') {
        if (!seen.has(node.ref)) {
          seen.add(node.ref);
          assertBoundComponents(
            rt.registry.getComposition(node.ref).regions,
            rt,
            seen,
          );
        }
      }
      visitNodes(node.children);
    }
  };
  for (const region of regions ?? []) {
    rt.assertRegion(region);
    visitNodes(region.components);
  }
}

/** Contract stored in website_template_versions for a v2 design pack. */
export function validateInstalledSiteContract(contract) {
  exactRecord(
    contract,
    ['kind', 'renderer', 'release', 'pack', 'packSha256'],
    'installed template contract',
  );
  exactRecord(
    contract.release,
    ['id', 'version', 'sourceRevision', 'manifestSha256', 'fileSha256'],
    'release provenance',
  );
  const release = contract.release;
  if (
    contract.kind !== installedSiteKind ||
    canonicalJson(contract.renderer) !==
      canonicalJson(siteRendererIdentity()) ||
    release.id !== bundleReleaseId ||
    release.version !== siteRendererVersion ||
    release.sourceRevision !== bundleSourceRevision ||
    release.manifestSha256 !== bundleManifestSha256 ||
    !/^[a-f0-9]{64}$/.test(release.fileSha256) ||
    contract.packSha256 !== sha256(canonicalJson(contract.pack))
  ) {
    throw new Error('Installed template identity mismatch');
  }
  validateSitePack(contract.pack);
}

export function isInstalledSiteContract(contract) {
  return contract?.kind === installedSiteKind;
}

/** Product (non acceptance-only) packs available in the pinned release. */
export function listReleasePacks() {
  const rt = requireRuntime();
  return rt.registry
    .listPacks()
    .filter((pack) => !pack.acceptanceOnly)
    .map((pack) => pack.id);
}

/**
 * Build the exact installable registry contract for a product pack in the
 * pinned release. This does not install anything; the governed install job
 * registers the result through the canonical database function.
 */
export function buildInstalledSiteContract(packId) {
  const rt = requireRuntime();
  if (!listReleasePacks().includes(packId)) throw new Error('Unknown pack');
  const stored = rt.registry.getPack(packId);
  const fileBytes = readFileSync(stored.path);
  const pack = JSON.parse(fileBytes.toString('utf8'));
  const contract = {
    kind: installedSiteKind,
    renderer: siteRendererIdentity(),
    release: {
      id: bundleReleaseId,
      version: siteRendererVersion,
      sourceRevision: bundleSourceRevision,
      manifestSha256: bundleManifestSha256,
      fileSha256: sha256(fileBytes),
    },
    pack,
    packSha256: sha256(canonicalJson(pack)),
  };
  validateInstalledSiteContract(contract);
  return contract;
}

const pageAnchor = (pageId) => 'site-page-' + pageId;
const idReference =
  /(\s)(id|for|aria-labelledby|aria-controls|aria-describedby)="([^"]*)"/g;

/** Page fragments share one document: namespace every element identity. */
function namespaceIds(html, pageId) {
  const ids = new Set([...html.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]));
  const prefix = pageAnchor(pageId) + '--';
  return html.replace(idReference, (all, space, name, value) => {
    const tokens = value.split(' ');
    if (!tokens.some((token) => ids.has(token))) return all;
    return (
      space +
      name +
      '="' +
      tokens
        .map((token) => (ids.has(token) ? prefix + token : token))
        .join(' ') +
      '"'
    );
  });
}

/** Defense in depth over the assembled document; any violation fails closed. */
function assertDeliverable(html, appOrigin) {
  // Tenant text is escaped, so markup and quoted attributes come only from
  // governed templates; these checks cannot be satisfied by content.
  const style = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
  if (
    /<(?:script|link|iframe|object|embed|form|base|img|svg|meta\s+http-equiv="refresh")\b/i.test(
      html.slice(html.indexOf('<body')),
    ) ||
    /\son[a-z]+="/i.test(html) ||
    /\s(?:src|srcset|action|formaction|style)="/i.test(html) ||
    /url\(|@import/i.test(style)
  ) {
    throw new Error('Rendered website contains unsafe markup');
  }
  // In-document navigation, or a governed offer action: exactly the
  // configured Becomuna origin and /discover/{deploymentId}, leaving the
  // frame only on activation and without referrer or opener.
  const offerHref = appOrigin
    ? new RegExp(
        '^' +
          appOrigin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
          '/discover/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
      )
    : null;
  for (const [tag, href] of html.matchAll(
    /<a\s(?:[^>]*\s)?href="([^"]*)"[^>]*>/g,
  )) {
    if (/^about:srcdoc#site-page-[a-z0-9-]+$/.test(href)) continue;
    if (
      offerHref?.test(href) &&
      tag.includes(' target="_top"') &&
      tag.includes(' rel="noopener noreferrer"')
    ) {
      continue;
    }
    throw new Error('Rendered website contains an unapproved link');
  }
  if (
    [...html.matchAll(/\shref="/g)].length !==
    [...html.matchAll(/<a\s(?:[^>]*\s)?href="/g)].length
  ) {
    throw new Error('Rendered website contains an unapproved link');
  }
  const ids = [...html.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]);
  if (new Set(ids).size !== ids.length) {
    throw new Error('Rendered website contains duplicate identities');
  }
  const known = new Set(ids);
  for (const [, , value] of html.matchAll(
    /\s(for|aria-labelledby|aria-controls|aria-describedby)="([^"]*)"/g,
  )) {
    for (const token of value.split(' ')) {
      if (!known.has(token)) {
        throw new Error('Rendered website contains a dangling reference');
      }
    }
  }
  for (const phrase of demonstrationCopy) {
    if (html.toLowerCase().includes(phrase.toLowerCase())) {
      throw new Error(
        'Rendered website contains demonstration copy: ' + phrase,
      );
    }
  }
}

/**
 * Compose the immutable snapshot projections: installed pack, brand and
 * public website. The caller has already authorized the snapshot.
 */
export function bindSiteSnapshot({ templateContract, brandTokens, content }) {
  if (!isInstalledSiteContract(templateContract)) return null;
  validateInstalledSiteContract(templateContract);
  exactRecord(content, ['website'], 'public website content');
  validateSiteBrand(brandTokens);
  validateSiteWebsite(content.website);
  const definition = {
    version: siteRendererVersion,
    pack: templateContract.pack,
    brand: brandTokens,
    website: content.website,
  };
  if (canonicalJson(definition).length > 512000) {
    throw new Error('Website definition exceeds bounds');
  }
  const rt = requireRuntime();
  for (const page of content.website.pages) {
    const composition = rt.compositionForPage(
      definition.pack,
      page,
      rt.registry,
    );
    assertBoundComponents(composition.regions, rt);
  }
  return {
    definition,
    definitionDigest: sha256(
      canonicalJson({
        renderer: templateContract.renderer,
        release: templateContract.release,
        definition,
      }),
    ),
  };
}

/**
 * One script-free, self-contained document holding every page. Navigation
 * uses in-document fragments so it works inside a sandboxed srcdoc frame.
 */
export function renderSiteDocument(
  { pack, brand, website },
  { appOrigin } = {},
) {
  const rt = requireRuntime();
  const pageIds = new Set(website.pages.map((page) => page.id));
  const pageHref = (pageId) =>
    pageIds.has(pageId) ? 'about:srcdoc#' + pageAnchor(pageId) : null;
  const articles = website.pages.map((page) => {
    const composition = rt.compositionForPage(pack, page, rt.registry);
    const ctx = {
      pack,
      brand,
      website,
      page,
      activePageId: page.id,
      viewport: 1280,
      linkMode: 'embedded',
      pageHref,
      compositionId: composition.id,
      // Tenant media requires authorized delivery bindings (not yet mapped);
      // reference sample assets never reach a tenant document.
      mediaLibrary: null,
      mediaBudget: { embeddedChars: 0, heroSeen: false },
    };
    ctx.headingPolicy = {
      contentOwnsTitle: rt.hasContentHeading(
        composition.regions,
        ctx,
        rt.registry,
      ),
      introRendered: false,
    };
    const regions = rt.renderRegions(
      composition.regions ?? [],
      ctx,
      rt.createBudget(),
      rt.registry,
    );
    const isChrome = (html, id) => html.includes('data-region="' + id + '"');
    const masthead = regions.filter((h) => isChrome(h, 'masthead')).join('');
    const footer = regions.filter((h) => isChrome(h, 'footer')).join('');
    const body = regions
      .filter((h) => !isChrome(h, 'masthead') && !isChrome(h, 'footer'))
      .join('\n');
    const anchor = pageAnchor(page.id);
    return (
      '<article class="wt-shell site-page" id="' +
      anchor +
      '"' +
      (page.id === 'home' ? ' data-home' : '') +
      ' data-wt-intent="' +
      rt.escapeHtml(page.intent) +
      '" data-wt-composition="' +
      rt.escapeHtml(composition.id) +
      '">' +
      namespaceIds(
        '<a class="wt-skip" href="about:srcdoc#' +
          anchor +
          '--main">Skip to content</a>' +
          masthead +
          '<main class="wt-main" id="main" tabindex="-1">' +
          body +
          '</main>' +
          footer,
        page.id,
      ) +
      '</article>'
    );
  });
  const vars = Object.entries(rt.cssVariables({ pack, brand }))
    .map(([key, value]) => key + ':' + value)
    .join(';');
  const home = website.pages.find((page) => page.id === 'home');
  const html =
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/>' +
    '<meta name="viewport" content="width=device-width, initial-scale=1"/>' +
    '<meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; style-src &apos;unsafe-inline&apos;; base-uri &apos;none&apos;; form-action &apos;none&apos;"/>' +
    '<title>' +
    rt.escapeHtml(home.title) +
    ' · ' +
    rt.escapeHtml(website.name) +
    '</title><style>[hidden]{display:none!important} :root{' +
    vars +
    '} ' +
    rt.baseCss() +
    ' ' +
    rt.componentStyles() +
    ' ' +
    rt.presentationCss() +
    ' ' +
    rt.responsiveCss() +
    ' .wt-shell.site-page{display:none}' +
    '.wt-shell.site-page:target,.wt-shell.site-page:has(:target){display:flex}' +
    'body:not(:has(.site-page:target,.site-page :target))>.wt-shell.site-page[data-home]{display:flex}' +
    '</style></head><body class="wt-pack-' +
    rt.escapeHtml(pack.id) +
    ' ' +
    rt.presentationClasses(pack) +
    '" data-wt-pack="' +
    rt.escapeHtml(pack.id) +
    '">' +
    articles.join('\n') +
    '</body></html>\n';
  assertDeliverable(html, appOrigin);
  return html;
}

/**
 * Merge live offerings into pages bound to them. The snapshot definition
 * and its digest are unchanged; offerings are current delivery data.
 */
function withOfferings(website, offerings, rt) {
  const bound = website.pages.filter(
    (page) => page.offerings === offeringsBinding,
  );
  if (!bound.length || !offerings) return { website, embedded: null };
  const { items } = rt.bindPublicOfferings(offerings.response, {
    appOrigin: offerings.appOrigin,
    timeZone: offerings.timeZone ?? 'UTC',
  });
  const ids = items.map((item) => item.id);
  const merged = {
    ...website,
    items: [...items, ...(website.items ?? [])],
    pages: website.pages.map((page) =>
      page.offerings === offeringsBinding
        ? { ...page, items: [...ids, ...(page.items ?? [])] }
        : page,
    ),
  };
  rt.requireWebsiteSpec(merged);
  return {
    website: merged,
    embedded: { pageIds: bound.map((page) => page.id), count: items.length },
  };
}

/**
 * Options: `offerings` is `{ response, appOrigin, timeZone? }`, where
 * response is the current listPublicWebsiteOfferings body for this website
 * and appOrigin the configured bare HTTPS Becomuna application origin.
 */
export function renderSiteSnapshot(snapshot, { offerings } = {}) {
  const bound = bindSiteSnapshot(snapshot);
  if (!bound) return null;
  const rt = requireRuntime();
  const appOrigin = offerings
    ? rt.applicationOrigin(offerings.appOrigin)
    : null;
  const { website, embedded } = withOfferings(
    bound.definition.website,
    offerings,
    rt,
  );
  const html = renderSiteDocument(
    { ...bound.definition, website },
    appOrigin ? { appOrigin } : {},
  );
  if (html.length > 1500000) throw new Error('Rendered website exceeds bounds');
  return {
    version: siteRendererVersion,
    title: bound.definition.website.name,
    definitionDigest: bound.definitionDigest,
    html,
    ...(embedded ? { offerings: embedded } : {}),
  };
}
