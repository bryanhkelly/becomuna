import { createBudget } from './limits.mjs';
import { baseCss, cssVariables, fontLinkForPack } from './tokens.mjs';
import { presentationCss, presentationClasses } from './presentation.mjs';
import { componentStyles } from './render-components.mjs';
import { escapeHtml } from './util.mjs';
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

export function compositionForPage(pack, page, registry = null) {
  const intent = page.intent;
  const map = pack.patterns ?? {};
  const id = page.compositionId ?? (Object.hasOwn(map,intent) ? map[intent] : undefined);
  if (!id) throw new Error(`No composition for intent ${intent} on pack ${pack.id}`);
  return { ...resolveComposition(registry ?? loadReferenceRegistry(), id), family: intent };
}

export function renderPage({
  pack,
  brand,
  website,
  pageId,
  viewport = 1280,
  registry = null,
  linkMode = 'query',
}) {
  if (!Number.isFinite(viewport) || viewport < 240 || viewport > 3840) throw new Error('Invalid viewport');
  registry ??= loadReferenceRegistry();
  requireWebsiteSpec(website);
  if (!['query','static','site-path'].includes(linkMode)) throw new Error('Invalid link mode');
  const page = (website.pages ?? []).find((p) => p.id === pageId);
  if (!page) throw new Error('Unknown page: ' + pageId);
  const composition = compositionForPage(pack, page, registry);
  const pageHref = createPageLinker({ website, pack, brand, mode: linkMode, viewport });
  const ctx = {
    pack,
    brand,
    website,
    page,
    activePageId: pageId,
    viewport,
    linkMode,
    pageHref,
    compositionId: composition.id,
    mediaLibrary: registry.mediaLibrary,
    presentedItems: new Set(),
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
<title>${escapeHtml(page.title)} · ${escapeHtml(website.name)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"/>
<link rel="stylesheet" href="${fontLinkForPack(pack, brand)}"/>
<style>[hidden]{display:none!important} :root{${varDecl}} ${baseCss()} ${componentStyles()} ${presentationCss()} ${responsiveCss()} ${homeLayoutCss()}</style>
</head><body class="wt-shell wt-pack-${escapeHtml(pack.id)} ${presentationClasses(pack)}" data-activity-page="${escapeHtml(page.id)}" data-wt-pack="${escapeHtml(pack.id)}" data-wt-intent="${escapeHtml(page.intent)}" data-wt-composition="${escapeHtml(composition.id)}">
<a class="wt-skip" href="#main" data-activity-ignore="accessibility">Skip to content</a>
${masthead}
<main class="wt-main" id="main" tabindex="-1">${bodyRegions}</main>
${footer}
<script>${navigationScript()}${interactionScript()}${scheduleInteractionScript()}</script>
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
}) {
  registry ??= loadReferenceRegistry();
  const pages = {};
  for (const page of website.pages ?? []) {
    pages[page.id] = renderPage({
      pack,
      brand,
      website,
      pageId: page.id,
      viewport,
      registry,
      linkMode,
    });
  }
  return { pages, pack: pack.id, brand: brand.id, website: website.id };
}