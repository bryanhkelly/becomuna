import { URL } from 'node:url';
import { readFileSync } from 'node:fs';

export const schema = JSON.parse(
  readFileSync(new URL('./schema.json', import.meta.url), 'utf8'),
);

function check(rule, value, path = '$') {
  const fail = () => {
    throw new Error('Invalid definition: ' + path);
  };
  if (rule.anyOf) {
    if (
      !rule.anyOf.some((option) => {
        try {
          check(option, value, path);
          return true;
        } catch {
          return false;
        }
      })
    )
      fail();
    return;
  }
  if ('const' in rule && value !== rule.const) fail();
  if (rule.enum && !rule.enum.includes(value)) fail();
  if (rule.type === 'null' && value !== null) fail();
  if (
    rule.type === 'string' &&
    (typeof value !== 'string' ||
      !value.isWellFormed() ||
      value.includes('\0') ||
      [...value].length < (rule.minLength ?? 0) ||
      [...value].length > (rule.maxLength ?? 10000) ||
      (rule.pattern && new RegExp(rule.pattern).exec(value)?.[0] !== value))
  )
    fail();
  if (rule.type === 'array') {
    if (
      !Array.isArray(value) ||
      value.length < rule.minItems ||
      value.length > rule.maxItems
    )
      fail();
    value.forEach((item, index) =>
      check(rule.items, item, path + '[' + index + ']'),
    );
  }
  if (rule.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail();
    for (const key of Object.keys(value))
      if (!Object.hasOwn(rule.properties, key)) fail();
    for (const key of rule.required) {
      if (!Object.hasOwn(value, key)) fail();
    }
    for (const key of Object.keys(value)) {
      check(rule.properties[key], value[key], path + '.' + key);
    }
  }
}

function unique(items, label) {
  if (new Set(items).size !== items.length)
    throw new Error('Duplicate ' + label);
}

function contrast(a, b) {
  const lum = (hex) => {
    const rgb = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  };
  const values = [lum(a), lum(b)].sort((x, y) => y - x);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

export function validate(definition) {
  check(schema, definition);
  const { website, pack, content, brand } = definition;
  const pages = new Map(website.pages.map((p) => [p.id, p]));
  const records = new Map(content.map((c) => [c.id, c]));
  unique(
    website.pages.map((p) => p.id),
    'page ID',
  );
  unique(
    website.pages.map((p) => p.slug),
    'route',
  );
  unique(
    content.map((c) => c.id),
    'content ID',
  );
  unique(website.navigation, 'navigation target');
  unique(pack.patterns, 'pattern');
  if (
    pages.get(website.home)?.slug !== '/' ||
    pages.get(website.home)?.parent !== null ||
    pages.get(website.home)?.pattern !== 'home'
  )
    throw new Error('Invalid home');
  if (
    contrast(brand.ink, brand.surface) < 4.5 ||
    contrast(brand.primary, brand.surface) < 4.5
  )
    throw new Error('Insufficient text contrast');
  for (const id of website.navigation)
    if (!pages.has(id)) throw new Error('Unresolved navigation');
  const used = new Set();
  for (const page of pages.values()) {
    if (!pack.patterns.includes(page.pattern))
      throw new Error('Unsupported pattern');
    if (page.id !== website.home && page.parent === null)
      throw new Error('Unrooted page');
    let current = page;
    const seen = new Set();
    while (current.parent !== null) {
      if (seen.has(current.id) || !pages.has(current.parent))
        throw new Error('Invalid hierarchy');
      seen.add(current.id);
      current = pages.get(current.parent);
    }
    for (const section of page.sections) {
      if (!records.has(section.ref)) throw new Error('Unresolved content');
      used.add(section.ref);
      const record = records.get(section.ref);
      if (section.kind !== 'collection' && record.items.length)
        throw new Error('Content items require collection section');
    }
  }
  for (const record of content)
    for (const item of record.items)
      if (item.page !== null && !pages.has(item.page))
        throw new Error('Unresolved item destination');
  return {
    unusedContent: content.filter((c) => !used.has(c.id)).map((c) => c.id),
  };
}

const escape = (value) =>
  value.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  );

const imageTypes = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/avif',
  'image/gif',
]);
const mediaKey = (item) =>
  JSON.stringify([item.source, item.purpose, item.assetId]);

/**
 * The definition carries immutable media identity, never a URL. Only the
 * already authorized SiteMediaObject projection and its signed URL, supplied
 * by the trusted delivery adapter, can resolve a reference. The renderer
 * does not issue requests, grant access, or independently verify stored bytes.
 */
function resolveMedia(content, options) {
  const references = content.flatMap((record) => record.media ?? []);
  const resolved = new Map();
  if (!references.length) return resolved;
  const origins = options.mediaOrigins ?? [];
  const bindings = options.media ?? [];
  if (!Array.isArray(origins) || !origins.length || !Array.isArray(bindings)) {
    throw new Error('Authorized media bindings required');
  }
  for (const reference of references) {
    if (!reference.alt.trim())
      throw new Error('Media alternative text required');
    const key = mediaKey(reference);
    const matches = bindings.filter((binding) => mediaKey(binding) === key);
    if (matches.length !== 1) throw new Error('Unresolved or ambiguous media');
    const binding = matches[0];
    if (
      binding.sha256 !== reference.sha256 ||
      !imageTypes.has(binding.contentType) ||
      !Number.isSafeInteger(binding.size) ||
      binding.size <= 0
    ) {
      throw new Error('Media identity or type mismatch');
    }
    let url;
    try {
      if (typeof binding.url !== 'string' || binding.url.length > 8192) {
        throw new Error('Invalid URL');
      }
      url = new URL(binding.url);
    } catch {
      throw new Error('Invalid media URL');
    }
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.hash ||
      !origins.includes(url.origin)
    ) {
      throw new Error('Unapproved media destination');
    }
    resolved.set(key, url.href);
  }
  return resolved;
}

export function renderPage(definition, pageId, options = {}) {
  return renderDocument(definition, pageId, options, false);
}

/** Self-contained preview/public readback inside an isolated document. */
export function renderEmbeddedSite(definition, options = {}) {
  return renderDocument(definition, undefined, options, true);
}

function renderDocument(definition, pageId, options, embedded) {
  const coverage = validate(definition);
  if (coverage.unusedContent.length) throw new Error('Unplaced content');
  const { website, pack, brand, content } = definition;
  const media = resolveMedia(content, options);
  const pages = new Map(website.pages.map((p) => [p.id, p]));
  const records = new Map(content.map((c) => [c.id, c]));
  const page = pages.get(embedded ? website.home : pageId);
  if (!page) throw new Error('Unknown page');
  const link = (id, label) =>
    '<a href="' +
    escape(embedded ? 'about:srcdoc#site-page-' + id : pages.get(id).slug) +
    '"' +
    (!embedded && id === pageId ? ' aria-current="page"' : '') +
    '>' +
    escape(label) +
    '</a>';
  const renderSections = (entry) =>
    entry.sections
      .map((section) => {
        const record = records.get(section.ref);
        const heading =
          '<h2>' +
          escape(record.title) +
          '</h2><p>' +
          escape(record.body) +
          '</p>' +
          (record.media ?? [])
            .map(
              (reference) =>
                '<figure><img src="' +
                escape(media.get(mediaKey(reference))) +
                '" alt="' +
                escape(reference.alt) +
                '" referrerpolicy="no-referrer" loading="lazy" decoding="async"></figure>',
            )
            .join('');
        if (section.kind !== 'collection')
          return (
            '<section class="' + section.kind + '">' + heading + '</section>'
          );
        return (
          '<section>' +
          heading +
          (record.items.length
            ? '<ul class="collection">' +
              record.items
                .map(
                  (item) =>
                    '<li><h3>' +
                    (item.page === null
                      ? escape(item.title)
                      : link(item.page, item.title)) +
                    '</h3><p>' +
                    escape(item.body) +
                    '</p></li>',
                )
                .join('') +
              '</ul>'
            : '<p>No items available.</p>') +
          '</section>'
        );
      })
      .join('');
  const css =
    ':root{color:' +
    brand.ink +
    ';background:' +
    brand.surface +
    ';font-family:' +
    (brand.font === 'serif' ? 'Georgia,serif' : 'system-ui,sans-serif') +
    ';--accent:' +
    brand.primary +
    '}*{box-sizing:border-box}body{margin:0;line-height:1.6;overflow-wrap:anywhere}a{color:var(--accent)}a:focus-visible{outline:3px solid currentColor;outline-offset:4px}header,main,footer{padding:clamp(1rem,4vw,3rem);max-width:75rem;margin:auto}header{display:flex;gap:1.5rem;align-items:center;flex-wrap:wrap;border-bottom:1px solid currentColor}' +
    (pack.masthead === 'centered'
      ? 'header{flex-direction:column;text-align:center}'
      : 'header{justify-content:space-between}') +
    'nav{display:flex;gap:1rem;flex-wrap:wrap}h1{font-size:clamp(2rem,5vw,4rem);line-height:1.15}h2{line-height:1.25}section{margin-block:2rem}figure{margin:1rem 0}figure img{display:block;max-width:100%;height:auto}.hero{border-block:1px solid var(--accent);padding-block:' +
    (pack.hero === 'editorial' ? '4rem' : '1rem') +
    '}.collection{padding:0;list-style:none;display:grid;gap:1rem;grid-template-columns:' +
    (pack.collection === 'grid'
      ? 'repeat(auto-fit,minmax(min(100%,15rem),1fr))'
      : '1fr') +
    '}.collection li{border:1px solid currentColor;padding:1rem}.skip{position:absolute;left:1rem;top:-10rem}.skip:focus{top:1rem;background:white;color:black;padding:1rem}';
  const embeddedCss = embedded
    ? 'main>article{display:none}main>article:target{display:block}main:not(:has(article:target))>article[data-home]{display:block}'
    : '';
  const body = embedded
    ? website.pages
        .map(
          (entry) =>
            '<article id="site-page-' +
            escape(entry.id) +
            '"' +
            (entry.id === website.home ? ' data-home' : '') +
            '><h1>' +
            escape(entry.title) +
            '</h1>' +
            renderSections(entry) +
            '</article>',
        )
        .join('')
    : '<h1>' + escape(page.title) + '</h1>' + renderSections(page);
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    (embedded
      ? '<meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; style-src &apos;unsafe-inline&apos;; img-src https:; base-uri &apos;none&apos;; form-action &apos;none&apos;">'
      : '') +
    '<title>' +
    escape(page.title + ' | ' + website.name) +
    '</title><style>' +
    css +
    embeddedCss +
    '</style></head><body><a class="skip" href="' +
    (embedded ? 'about:srcdoc#main' : '#main') +
    '">Skip to content</a><header><strong>' +
    link(website.home, website.name) +
    '</strong><nav aria-label="Main navigation">' +
    website.navigation.map((id) => link(id, pages.get(id).title)).join('') +
    '</nav></header><main id="main" tabindex="-1">' +
    body +
    '</main><footer>' +
    escape(website.name) +
    '</footer></body></html>\n'
  );
}
