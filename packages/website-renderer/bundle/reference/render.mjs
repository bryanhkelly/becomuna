import { createBudget } from './limits.mjs';
import { baseCss, cssVariables, fontLinkForPack } from './tokens.mjs';
import { presentationCss, presentationClasses } from './presentation.mjs';
import { componentStyles } from './render-components.mjs';
import { escapeHtml, websiteIndex } from './util.mjs';
import { resolveComposition } from './resolve-composition.mjs';
import { loadReferenceRegistry } from './registry.mjs';
import { renderRegions, hasContentHeading } from './render-tree.mjs';
import { createPageLinker } from './links.mjs';
import { interactionScript } from './interactions.mjs';
import { scheduleInteractionScript } from './schedule.mjs';
import { responsiveCss } from './responsive.mjs';
import { homeLayoutCss } from './home-layouts.mjs';
import { navigationScript } from './navigation.mjs';
import { requireWebsiteSpec } from './validate-website.mjs';
import { bindValidatedWebsiteSearch } from './search-layouts.mjs';
import { compileHostBindings } from './host-bindings.mjs';

export function compositionForPage(pack, page, registry = null) {
  const intent = page.intent;
  const map = pack.patterns ?? {};
  const id = page.compositionId ?? (Object.hasOwn(map,intent) ? map[intent] : undefined);
  if (!id) throw new Error(`No composition for intent ${intent} on pack ${pack.id}`);
  return { ...resolveComposition(registry ?? loadReferenceRegistry(), id), family: intent };
}

/** Host-controlled canonical origin only, never a site-spec field. */
export function canonicalOrigin(value) {
  if (typeof value !== 'string') throw new Error('Invalid canonical origin');
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash)
    throw new Error('Invalid canonical origin');
  return url.origin;
}

export function renderPage(options) {
  requireWebsiteSpec(options.website);
  return renderValidatedPage(options, websiteIndex(options.website));
}

function renderValidatedPage({
  pack,
  brand,
  website,
  pageId,
  viewport = 1280,
  registry = null,
  linkMode = 'query',
  searchBinding = null,
  pageBase,
  searchQuery = '',
  hostOrigin,
  hostBindings,
}, index) {
  if (!Number.isFinite(viewport) || viewport < 240 || viewport > 3840) throw new Error('Invalid viewport');
  registry ??= loadReferenceRegistry();
  if (!['query','static','site-path','host'].includes(linkMode)) throw new Error('Invalid link mode');
  const page = index.pages.get(pageId);
  if (!page) throw new Error('Unknown page: ' + pageId);
  const composition = compositionForPage(pack, page, registry);
  const pageHref = createPageLinker({ website, pack, brand, mode: linkMode, viewport, pageBase });
  const hosted = linkMode === 'host';
  if (hostOrigin !== undefined && !hosted) throw new Error('Canonical origin is only for host delivery');
  const canonical = hostOrigin === undefined ? null : new URL(pageHref(pageId), canonicalOrigin(hostOrigin)).href;
  // A separately delivered page uses its own canonical URL for server search.
  // The reference renderer's sample assets and client-side demo scripts never
  // accompany a host-bound page.
  if (hosted && searchBinding) throw new Error('Host search binding is derived from the page route');
  const binding = hosted && page.intent === 'search'
    ? {action:pageHref(pageId),query:searchQuery}
    : searchBinding;
  if (!hosted && hostBindings !== undefined) throw new Error('Operational bindings require host delivery');
  const operational = hosted ? compileHostBindings(hostBindings,website,index) : null;
  const ctx = {
    pack,
    brand,
    website,
    websiteIndex: index,
    page,
    activePageId: pageId,
    viewport,
    linkMode,
    pageHref,
    compositionId: composition.id,
    mediaLibrary: hosted ? operational.mediaLibrary : registry.mediaLibrary,
    hostSchedule: hosted ? operational.schedules.get(pageId) ?? [] : undefined,
    hostInquiry: hosted ? operational.inquiries.get(pageId) ?? null : undefined,
    presentedItems: new Set(),
    ...(binding ? {boundSearch:bindValidatedWebsiteSearch(website,page,binding,index)} : {}),
    mediaBudget: { embeddedChars:0, heroSeen:false },
  };
  ctx.headingPolicy = { contentOwnsTitle: hasContentHeading(composition.regions, ctx, registry), introRendered: false };
  const budget = createBudget();
  const regionHtml = renderRegions(composition.regions ?? [], ctx, budget, registry);
  const masthead = regionHtml.filter((h) => h.includes('data-region="masthead"')).join('');
  const footer = regionHtml.filter((h) => h.includes('data-region="footer"')).join('');
  const bodyRegions = regionHtml.filter((h) => !h.includes('data-region="masthead"') && !h.includes('data-region="footer"')).join('\n');
  const vars = cssVariables({ pack, brand });
  const varDecl = Object.entries(vars)
    .map(([k, v]) => `${k}:${v}`)
    .join(';');
  const html = `<!DOCTYPE html><html lang="en"><head>
<meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${escapeHtml(page.title === website.name ? website.name : page.title + ' · ' + website.name)}</title>
${canonical ? `<link rel="canonical" href="${escapeHtml(canonical)}"/>${page.description ? `<meta name="description" content="${escapeHtml(page.description)}"/>` : ''}` : ''}
${hosted ? '' : `<link rel="preconnect" href="https://fonts.googleapis.com"/>
<link rel="stylesheet" href="${fontLinkForPack(pack, brand)}"/>`}
<style>[hidden]{display:none!important} :root{${varDecl}} ${baseCss()} ${componentStyles()} ${presentationCss()} ${responsiveCss()} ${homeLayoutCss()}</style>
</head><body class="wt-shell wt-pack-${escapeHtml(pack.id)} ${presentationClasses(pack)}" data-activity-page="${escapeHtml(page.id)}" data-wt-pack="${escapeHtml(pack.id)}" data-wt-intent="${escapeHtml(page.intent)}" data-wt-composition="${escapeHtml(composition.id)}">
<a class="wt-skip" href="#main" data-activity-ignore="accessibility">Skip to content</a>
${masthead}
<main class="wt-main" id="main" tabindex="-1">${bodyRegions}</main>
${footer}
${hosted ? '' : `<script>${navigationScript()}${interactionScript()}${scheduleInteractionScript()}</script>`}
</body></html>`;
  if(html.length>8*1024*1024)throw new RangeError('Rendered page character budget exceeded');
  return { html, compositionId: composition.id, budget };
}

export function renderSiteBundle({
  pack,
  brand,
  website,
  viewport = 1280,
  registry = null,
  linkMode = 'query',
  pageBase,
  hostOrigin,
}) {
  registry ??= loadReferenceRegistry();
  requireWebsiteSpec(website);
  const index = websiteIndex(website);
  const pages = {};
  let totalChars = 0;
  for (const page of website.pages ?? []) {
    const rendered = renderValidatedPage({
      pack,
      brand,
      website,
      pageId: page.id,
      viewport,
      registry,
      linkMode,
      pageBase,
      hostOrigin,
    }, index);
    totalChars += rendered.html.length;
    if(totalChars > 32*1024*1024) throw new RangeError('Rendered site character budget exceeded');
    pages[page.id] = rendered;
  }
  return { pages, pack: pack.id, brand: brand.id, website: website.id };
}