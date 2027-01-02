import { escapeHtml, pageItems, firstItem, itemMap } from './util.mjs';
import { LIMITS } from './limits.mjs';
import { offerHtml, offerStyles, offerText } from './offer.mjs';
import { packSkin } from './tokens.mjs';
import { heroInnerHtml } from './hero-layouts.mjs';
import { detailContent, detailInnerHtml } from './detail-layouts.mjs';
import { articleInnerHtml } from './editorial-layouts.mjs';
import { peopleGridInnerHtml } from './directory-layouts.mjs';
import { landingInnerHtml } from './landing-layouts.mjs';
import { contactInnerHtml, formInnerHtml } from './contact-form-layouts.mjs';
import { comparisonInnerHtml } from './comparison-layouts.mjs';
import { searchInnerHtml, hasSearchSection, boundSearchResults } from './search-layouts.mjs';
import { informationInnerHtml } from './information-layouts.mjs';
import { campaignInnerHtml } from './campaign-layouts.mjs';
import { scheduleInnerHtml } from './schedule.mjs';
import { mediaHtml } from './media.mjs';
import { pageForIntent, itemDestination } from './links.mjs';
import { HOME_COLLECTIONS, HOME_LINK_LAYOUTS, groupByKind } from './home-layouts.mjs';

/** A home page titled with the institution's own name already appears beside it in the masthead,
 * so navigation calls it Home. */
function pageLabel(website, page) {
  return page.intent === 'home' && page.title === website.name ? 'Home' : page.title ?? page.id;
}

function navHtml(ctx) {
  const { website, activePageId } = ctx;
  const pagesById = new Map((website.pages ?? []).map((p) => [p.id, p]));
  let menus = 0;
  const contains = (node, id) => (node.children ?? []).some((c) => c.id === id || contains(c, id));
  function link(node, depth = 0) {
    const page = pagesById.get(node.id);
    if (!page) return '';
    const children = (node.children ?? [])
      .map((c) => link(c, depth + 1))
      .filter(Boolean)
      .join('');
    // Only the first level opens as a menu. Without JavaScript the toggle stays hidden and the list stays visible.
    const menuId = children && depth === 0 ? `wt-subnav-${++menus}` : '';
    const toggle = menuId ? `<button class="wt-subnav-toggle" type="button" data-wt-subnav-toggle data-activity-action="website.navigation.toggle" aria-controls="${menuId}" aria-expanded="true" hidden><span class="wt-sr">More in ${escapeHtml(pageLabel(website, page))}</span></button>` : '';
    const sub = children ? `${toggle}<ul class="wt-subnav"${menuId ? ` id="${menuId}"` : ''}>${children}</ul>` : '';
    const active = node.id === activePageId ? ' aria-current="page"' : '';
    const href = ctx.pageHref ? ctx.pageHref(node.id) : `?page=${escapeHtml(node.id)}`;
    const section = menuId && contains(node, activePageId) ? ' class="is-current-section"' : '';
    return `<li${section}><a href="${href}" data-activity-action="website.navigation.select" data-activity-target="${escapeHtml(node.id)}"${active}>${escapeHtml(pageLabel(website, page))}</a>${sub}</li>`;
  }
  const items = (website.nav ?? []).map((n) => link(n)).join('');
  return `<ul class="wt-nav">${items}</ul>`;
}

function mastheadClass(pack) {
  return `wt-masthead wt-masthead--${packSkin(pack).masthead}`;
}

export function renderComponent(node, ctx, budget) {
  if (budget.nodes > LIMITS.maxNodes) return '<!-- node limit -->';
  const type = node.component;
  const variant = node.variant ?? 'default';
  const handlers = {
    masthead,
    footer,
    hero,
    'home-support': homeSupport,
    'page-intro': pageIntro,
    'item-collection': itemCollection,
    'detail-hero': detailHero,
    article,
    'people-grid': peopleGrid,
    contact,
    'form-block': formBlock,
    schedule,
    search,
    comparison,
    multimedia,
    information,
    campaign,
    'item-spotlight': itemSpotlight,
    'fact-row': factRow,
    'filter-chips': filterChips,
    'media-band': mediaBand,
    breadcrumb,
    'link-rail': linkRail,
    'item-row': itemRow,
  };
  const fn = Object.hasOwn(handlers, type) ? handlers[type] : null;
  if (!fn) throw new Error('Unimplemented component: '+String(type));
  return fn(variant, node, ctx, budget);
}

function masthead(variant, _node, ctx) {
  const { website, pack } = ctx;
  const cls = variant === 'auto' ? mastheadClass(pack) : `wt-masthead wt-masthead--${escapeHtml(variant)}`;
  const home = website.pages?.find((p) => p.intent === 'home');
  const title = website.name ?? home?.title ?? 'Site';
  const homeHref = home ? ctx.pageHref(home.id) : null;
  return `<div class="${cls}"><div class="wt-masthead__inner">
  ${homeHref ? `<a class="wt-brand wt-display" href="${homeHref}" data-activity-action="website.navigation.home" data-activity-target="${escapeHtml(home.id)}">${escapeHtml(title)}</a>` : `<span class="wt-brand wt-display">${escapeHtml(title)}</span>`}
  <button class="wt-nav-toggle wt-btn wt-btn--ghost" type="button" data-wt-nav-toggle data-activity-action="website.navigation.toggle" aria-controls="wt-primary-nav" aria-expanded="true" hidden>Menu</button>
  <nav id="wt-primary-nav" data-wt-primary-nav aria-label="Primary">${navHtml(ctx)}</nav>
</div></div>`;
}

function footer(_variant, _node, ctx) {
  const note = ctx.website.notice ?? (['host', 'embedded'].includes(ctx.linkMode) ? '' : 'Synthetic demonstration content.');
  const groups = [
    ['Explore', ['home','landing','category','collection','detail','search','comparison','schedule']],
    ['People and stories', ['directory','editorial','multimedia']],
    ['Information and support', ['information','campaign','contact','form']],
  ];
  const assigned = new Set(groups.flatMap(([, intents]) => intents));
  const all = [...groups, ['Other pages', null]];
  const columns = all.map(([label, intents]) => {
    const pages = (ctx.website.pages ?? []).filter(p => p.footerNavigation !== false && (intents ? intents.includes(p.intent) : !assigned.has(p.intent)));
    if (!pages.length) return '';
    return `<section><h2>${label}</h2><ul>${pages.map(p => `<li><a href="${ctx.pageHref(p.id)}" data-activity-action="website.footer.navigate" data-activity-target="${escapeHtml(p.id)}"${p.id === ctx.activePageId ? ' aria-current="page"' : ''}>${escapeHtml(pageLabel(ctx.website, p))}</a></li>`).join('')}</ul></section>`;
  }).join('');
  return `<div class="wt-footer"><div class="wt-footer__inner">
  <nav class="wt-footer__nav" aria-label="All website pages">${columns}</nav>
  ${note ? `<p class="wt-muted">${escapeHtml(note)}</p>` : ''}
</div></div>`;
}

function hero(variant, _node, ctx) {
  const { page, website } = ctx;
  const items = pageItems(page, website, ctx.websiteIndex);
  const lead = items[0];
  const secondary = items[1];
  const title = page.title ?? lead?.title ?? website.name;
  const summary = page.description ?? (page.intent === 'home' ? website.tagline : undefined) ?? lead?.summary ?? '';
  const media = mediaHtml(ctx, 'hero', lead);
  const secondaryMedia = secondary ? mediaHtml(ctx, 'hero', secondary, {page:false}) : '';
  const explore = pageForIntent(website, ['collection','category','search','directory'], page.id);
  const contact = pageForIntent(website, ['form','contact'], page.id);
  const actions = '<div class="wt-hero__actions">' + [
    explore && `<a class="wt-btn" href="${ctx.pageHref(explore.id)}" data-activity-action="website.hero.explore" data-activity-target="${escapeHtml(explore.id)}">Explore offerings</a>`,
    contact && `<a class="wt-btn wt-btn--ghost" href="${ctx.pageHref(contact.id)}" data-activity-action="website.hero.contact" data-activity-target="${escapeHtml(contact.id)}">Get in touch</a>`,
  ].filter(Boolean).join('') + '</div>';
  if (page.intent === 'landing') {
    return landingInnerHtml(variant, ctx, { title, summary, actions, media });
  }
  return heroInnerHtml(variant, ctx, { media, secondaryMedia, title, summary, secondary, actions });
}

function homeSupport(variant, _node, ctx) {
  const arranged = HOME_LINK_LAYOUTS.includes(variant);
  const tone = variant === 'auto' || arranged ? packSkin(ctx.pack).heroTone : variant;
  // Pillars lead to the site's main sections, never to a page the home entries below already open.
  const paths = variant === 'pillars'
    ? [['collection'],['directory'],['information','contact']]
    : tone === 'workspace'
      ? [['search','collection'],['schedule'],['information']]
      : tone === 'hub'
        ? [['directory'],['schedule','collection'],['information','contact']]
        : [['editorial'],['collection','form'],['information','directory']];
  const seen = new Set(variant === 'pillars' ? pageItems(ctx.page, ctx.website, ctx.websiteIndex).map(item => itemDestination(ctx.website, item, ctx.websiteIndex)?.id) : []);
  const pages = paths.map(intents => pageForIntent(ctx.website, intents, ctx.page.id)).filter(p => p && !seen.has(p.id) && seen.add(p.id));
  if (!pages.length) return '';
  if (arranged) {
    return `<nav class="wt-home-support" aria-label="Highlights"><ul class="wt-links wt-links--${escapeHtml(variant)}">${pages.map(p => `<li><a href="${ctx.pageHref(p.id)}" data-activity-action="website.overview.navigate" data-activity-target="${escapeHtml(p.id)}">${escapeHtml(p.title ?? p.id)}</a>${p.description ? `<p>${escapeHtml(p.description)}</p>` : ''}</li>`).join('')}</ul></nav>`;
  }
  return `<section class="wt-home-support wt-home-support--${escapeHtml(tone)}" aria-label="Highlights">
  <div class="wt-grid wt-grid--3">${pages.map(p => `<article class="wt-card"><h2 class="wt-display"><a href="${ctx.pageHref(p.id)}" data-activity-action="website.overview.navigate" data-activity-target="${escapeHtml(p.id)}">${escapeHtml(p.title ?? p.id)}</a></h2>${p.description ? `<p>${escapeHtml(p.description)}</p>` : ''}</article>`).join('')}</div></section>`;
}

function pageIntro(variant, _node, ctx) {
  if (ctx.headingPolicy) {
    if (ctx.headingPolicy.contentOwnsTitle || ctx.headingPolicy.introRendered) return '';
    ctx.headingPolicy.introRendered = true;
  }
  const { page } = ctx;
  const comp = ctx.compositionId ?? '';
  const sub =
    comp.startsWith('category-') ? comp.slice(9) : comp.startsWith('collection-') ? comp.slice(11) : variant;
  return `<header class="wt-page-intro wt-page-intro--${escapeHtml(variant)} wt-page-intro--${escapeHtml(sub)}">
  <h1 class="wt-display">${escapeHtml(page.title)}</h1>
  ${page.description ? `<p class="wt-lead">${escapeHtml(page.description)}</p>` : ''}
</header>`;
}

function collectionScope(page, website, node, variant, index) {
  const scoped = pageItems(page, website, index);
  if (node?.bind?.scope !== 'related' && variant !== 'editorial-related') return scoped;
  const primary = scoped[0];
  return scoped.filter((item) => item.id !== primary?.id);
}

export function itemCollection(variant, node, ctx) {
  const { page, website } = ctx;
  const isSearch = variant === 'search-results';
  if (isSearch && ctx.boundSearch) return boundSearchResults(ctx);
  let allItems = isSearch ? (website.items ?? []) : collectionScope(page, website, node, variant, ctx.websiteIndex);
  // A related list does not repeat an entry the page has already presented, such as a class's facilitator.
  if (node?.bind?.scope === 'related') allItems = allItems.filter((item) => !ctx.presentedItems?.has(item.id));
  const spotlighted = !isSearch && variant === 'editorial' && ctx.compositionId === 'collection-editorial' && allItems.length > 0;
  if (spotlighted) allItems = allItems.slice(1);
  const items = allItems.slice(0, LIMITS.maxCollectionItems);
  if (items.length === 0 && !isSearch) {
    if (node?.bind?.scope === 'related' || variant === 'editorial-related' || spotlighted) return '';
    // A home page introduces the site in its hero; with no entries it needs no empty state.
    if (page.intent === 'home') return '';
    if (page.offerings === 'open-registration') {
      return '<section class="wt-empty" role="status"><p class="wt-display">Programs are being planned</p><p class="wt-muted">Details and availability will be confirmed before registration opens.</p></section>';
    }
    return '<section class="wt-empty" role="status"><p class="wt-display">No items listed</p><p class="wt-muted">Check this page again when new items are available.</p></section>';
  }
  const cardCls = `wt-item wt-item--${escapeHtml(variant)} wt-item--card-${packSkin(ctx.pack).card}`;
  const sectionIds = new Set(page.items ?? []);
  const level = variant === 'kinds' ? 'h3' : 'h2';
  // A kind tells entries apart; a home page holding only the institution's own words needs no 'article' label.
  const ownWords = page.intent === 'home' && items.every((item) => item.kind === 'article');
  const cardList = items.map((item) => {
    const destination = itemLink(ctx, item);
    const href = destination && itemDestination(website, item, ctx.websiteIndex)?.id !== page.id ? destination : null;
    const image = mediaHtml(ctx, 'card', item, {page:false});
    const summary = item.summary?.trim();
    const duration = Number.isFinite(item.durationMinutes) && item.durationMinutes > 0 ? item.durationMinutes + ' min' : '';
    return `<article class="${cardCls}" data-wt-entry data-kind="${escapeHtml(item.kind)}" data-in-scope="${sectionIds.has(item.id)}" data-text="${escapeHtml([item.title, item.summary, item.kind, duration, offerText(item)].filter(Boolean).join(' ').slice(0, LIMITS.maxStringLength))}">
        ${image ? `<div class="wt-item__media">${image}</div>` : ''}
        <div class="wt-item__body">
          ${ownWords && !duration ? '' : `<p class="wt-item__meta">${ownWords ? '' : `<span>${escapeHtml(item.kind)}</span>`}${duration ? `<span class="wt-item__duration">${escapeHtml(duration)}</span>` : ''}</p>`}
          <${level} class="wt-display">${href ? `<a href="${href}" data-activity-action="website.content.open">${escapeHtml(item.title)}</a>` : escapeHtml(item.title)}</${level}>
          ${summary ? `<p class="wt-item__summary">${escapeHtml(summary)}</p>` : ''}
          ${offerHtml(item)}
        </div>
      </article>`;
  });
  let layout = 'wt-collection wt-collection--grid';
  if (variant === 'list' || variant === 'rows' || variant === 'search-results' || variant === 'index')
    layout = 'wt-collection wt-collection--list';
  else if (variant === 'grouped' || variant === 'destinations') layout = 'wt-collection wt-collection--grouped';
  else if (variant === 'faceted') layout = 'wt-collection wt-collection--faceted';
  else if (variant === 'cinematic') layout = 'wt-collection wt-collection--cinematic';
  else if (variant === 'editorial' || variant === 'editorial-related') layout = 'wt-collection wt-collection--editorial';
  else if (variant === 'tiles') layout = 'wt-collection wt-collection--tiles';
  else if (variant === 'featured') layout = 'wt-collection wt-collection--featured';
  else if (HOME_COLLECTIONS.includes(variant)) layout = `wt-collection wt-collection--home wt-collection--${variant}`;

  const cards = variant === 'featured' && cardList.length > 1
    ? cardList[0] + '<div class="wt-collection__rest">' + cardList.slice(1).join('') + '</div>'
    : variant === 'kinds'
      ? groupByKind(items, cardList).map(({ heading, entries }) => `<section class="wt-kind"><h2 class="wt-display wt-kind__heading">${escapeHtml(heading)}</h2>${entries.join('')}</section>`).join('')
      : cardList.join('');
  const limitNote = allItems.length > LIMITS.maxCollectionItems
    ? `<p class="wt-muted">Showing the first ${LIMITS.maxCollectionItems} of ${allItems.length} items.</p>` : '';
  const status = !isSearch && allItems.length ? '<p class="wt-sr" role="status" data-wt-search-status></p>' : '';
  return `<section class="${layout}" ${isSearch ? 'data-wt-search-results' : ''} aria-label="${escapeHtml(page.title)}">${cards}</section>${limitNote}${status}`;
}

function detailHero(variant, _node, ctx) {
  const content = detailContent(ctx.page, ctx.website, ctx.websiteIndex);
  if (content.person) ctx.presentedItems?.add(content.person.id);
  return detailInnerHtml(variant, ctx, {
    ...content,
    pageHref: ctx.pageHref,
    media: mediaHtml(ctx, 'detail', content.primary),
  });
}

function article(variant, _node, ctx) {
  const { page, website } = ctx;
  const art = firstItem(page, website, 'article', ctx.websiteIndex) ?? firstItem(page, website, null, ctx.websiteIndex);
  const paras = (art?.body ?? [art?.summary ?? '']).flat();
  const media = mediaHtml(ctx, 'editorial', art);
  return articleInnerHtml(variant, { ...ctx, blocks: { media } }, { art, page, paras });
}

function peopleGrid(variant, _node, ctx) {
  const entries = pageItems(ctx.page, ctx.website, ctx.websiteIndex).slice(0, LIMITS.maxCollectionItems);
  return peopleGridInnerHtml(variant, entries, item => mediaHtml(ctx, 'portrait', item, {page:false}), item => itemLink(ctx, item));
}

function contact(variant, _node, ctx) {
  return contactInnerHtml(variant, ctx);
}

function formBlock(variant, _node, ctx) {
  return formInnerHtml(variant, ctx);
}

function schedule(variant, _node, ctx) {
  return scheduleInnerHtml(variant, ctx);
}

function search(variant, _node, ctx) {
  const page = ctx.page;
  const q = page.query ?? '';
  return searchInnerHtml(variant, ctx, { q, hitCount: Math.min(ctx.website.items?.length ?? 0, LIMITS.maxCollectionItems) });
}

function comparison(variant, _node, ctx) {
  const page = ctx.page;
  const map = (ctx.websiteIndex?.items ?? itemMap(ctx.website));
  const items = (page.items ?? []).map((id) => map.get(id)).filter(Boolean);
  const cols = items;
  const facts = page.facts ?? [];
  const factRows =
    facts.length > 0
      ? `<div class="wt-table-scroll" role="region" aria-label="Comparison attributes" tabindex="0"><table class="wt-table"><thead><tr><th scope="col">Attribute</th>${cols.map((c) => `<th scope="col">${escapeHtml(c.title)}</th>`).join('')}</tr></thead><tbody>${facts.map((f) => `<tr><th scope="row">${escapeHtml(f.label)}</th>${(f.values ?? []).map((v) => `<td>${v === null || v === undefined || v === '' ? '' : escapeHtml(String(v))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
      : '';
  return comparisonInnerHtml(variant, ctx, { cols, facts, factRows });
}

function multimedia(variant, _node, ctx) {
  const page = ctx.page;
  const media = page.media;
  const transcript = (media?.transcript ?? []).map((p) => `<p>${escapeHtml(p)}</p>`).join('');
  const chapters = (media?.chapters ?? [])
    .map((c) => `<li>${escapeHtml(c.label)} <span class="wt-muted">· ${c.startSeconds}s</span></li>`)
    .join('');
  return `<section class="wt-multimedia wt-multimedia--${escapeHtml(variant)}">
  <h1 class="wt-display">${escapeHtml(page.title ?? 'Media library')}</h1>
  ${ctx.page.description ? `<p class="wt-lead">${escapeHtml(ctx.page.description)}</p>` : ''}
  ${transcript || '<p class="wt-muted">No media or transcript available.</p>'}
  ${chapters ? `<h2>Chapters</h2><ol>${chapters}</ol>` : ''}
</section>`;
}

function information(variant, _node, ctx) {
  return informationInnerHtml(variant, ctx);
}

function campaign(variant, _node, ctx) {
  const learn = pageForIntent(ctx.website, ['collection','category','information','contact'], ctx.page.id);
  const ctaHref = learn ? ctx.pageHref(learn.id) : null;
  return campaignInnerHtml(variant, ctx, { ctaHref, targetId: learn?.id });
}

function itemSpotlight(_variant, _node, ctx) {
  const item = firstItem(ctx.page, ctx.website, null, ctx.websiteIndex);
  if (!item) return '';
  const destination = itemDestination(ctx.website, item, ctx.websiteIndex);
  const href = destination && destination.id !== ctx.page.id ? itemLink(ctx, item) : null;
  const title = escapeHtml(item.title);
  const heading = href ? `<a href="${href}" data-activity-action="website.content.open">${title}</a>` : title;
  return `<aside class="wt-spotlight wt-card"><h2 class="wt-display">${heading}</h2>${item.summary ? `<p>${escapeHtml(item.summary)}</p>` : ''}${offerHtml(item)}</aside>`;
}

function filterChips(variant, _node, ctx) {
  if (ctx.boundSearch) return ''; // server-bound search has no client-side filters
  if (ctx.page.intent === 'schedule') return ''; // schedule owns its date/format controls
  const isSearch = ctx.page.intent === 'search';
  const items = (isSearch ? ctx.website.items ?? [] : pageItems(ctx.page, ctx.website, ctx.websiteIndex)).slice(0, LIMITS.maxCollectionItems);
  if (!isSearch && !items.length) return ''; // nothing to filter
  const kinds = [...new Set(items.map(i => i.kind))].filter(Boolean).sort();
  if (variant === 'scope' && isSearch && !hasSearchSection(ctx)) return '';
  const choices = variant === 'scope' && isSearch
    ? [['section', 'This section'], ['site', 'Entire site']].map(([value, label]) =>
        `<button type="button" class="wt-chip" data-wt-scope="${value}" data-activity-action="website.filter.scope" aria-pressed="false">${label}</button>`)
    : [['', 'All'], ...kinds.map(kind => [kind, kind])].map(([value, label]) =>
        `<button type="button" class="wt-chip" data-wt-kind="${escapeHtml(value)}" data-activity-action="website.filter.kind" aria-pressed="false">${escapeHtml(label)}</button>`);
  return `<div class="wt-chips wt-chips--${escapeHtml(variant)}" role="group" aria-label="Filters" data-wt-filters hidden>${choices.join('')}</div>`;
}

function mediaBand(variant, _node, ctx) {
  const item = firstItem(ctx.page,ctx.website,null,ctx.websiteIndex);
  const media = mediaHtml(ctx,'band',item);
  return media ? `<div class="wt-media-band wt-media-band--${escapeHtml(variant)}">${media}</div>` : '';
}

function breadcrumb(_variant, _node, ctx) {
  return `<nav class="wt-breadcrumb" aria-label="Breadcrumb">
  ${pageForIntent(ctx.website, ['home']) ? `<a href="${ctx.pageHref(pageForIntent(ctx.website, ['home']).id)}" data-activity-action="website.breadcrumb.home" data-activity-target="${escapeHtml(pageForIntent(ctx.website, ['home']).id)}">Home</a> <span aria-hidden="true">/</span>` : ''} <span>${escapeHtml(ctx.page?.title ?? 'Page')}</span>
</nav>`;
}

function linkRail(_variant, _node, ctx) {
  const pages = (ctx.website.pages ?? []).filter((p) => ['collection', 'directory', 'contact'].includes(p.intent)).slice(0, 4);
  return `<aside class="wt-link-rail"><h2 class="wt-display">Explore</h2><ul>
  ${pages.map((p) => `<li><a href="${ctx.pageHref ? ctx.pageHref(p.id) : `?page=${escapeHtml(p.id)}`}" data-activity-action="website.related.navigate" data-activity-target="${escapeHtml(p.id)}">${escapeHtml(p.title)}</a></li>`).join('')}
  </ul></aside>`;
}

function itemRow(variant, _node, ctx) {
  const item = ctx.repeatItem;
  if (!item) return '';
  const href = itemLink(ctx, item);
  return `<article class="wt-item-row wt-item-row--${escapeHtml(variant)}">
  <h3>${href ? `<a href="${href}" data-activity-action="website.content.open">${escapeHtml(item.title)}</a>` : escapeHtml(item.title)}</h3>
  <p class="wt-muted">${escapeHtml(item.summary ?? '')}</p>
</article>`;
}

function factRow(_variant, _node, ctx) {
  const facts = (ctx.page.facts ?? []).filter((fact) => fact?.label && Array.isArray(fact.values));
  if (!facts.length) return '';
  return `<div class="wt-facts wt-grid wt-grid--3" role="list">${facts.slice(0, 3).map((fact) => {
    const value = fact.values.find((entry) => entry !== null && entry !== undefined && String(entry).trim() !== '');
    return `<div class="wt-card" role="listitem"><strong>${escapeHtml(fact.label)}</strong>${value !== undefined ? `<p class="wt-muted">${escapeHtml(String(value))}</p>` : ''}</div>`;
  }).join('')}</div>`;
}

function findPage(website, intent) {
  return (website.pages ?? []).find((p) => p.intent === intent);
}

function itemLink(ctx, item) {
  const page = itemDestination(ctx.website, item, ctx.websiteIndex);
  if (!page) return null;
  return ctx.pageHref ? ctx.pageHref(page.id) : '?page=' + encodeURIComponent(page.id);
}

export function componentStyles() {
  return offerStyles() + '\n' + `
.wt-footer__nav{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:1.25rem;margin-bottom:1.25rem}
.wt-footer__nav h2{font-size:1rem;margin:.25rem 0 .5rem}
.wt-footer__nav ul{list-style:none;padding:0;margin:0;display:grid;gap:.4rem}
.wt-footer__nav a{color:var(--wt-ink);overflow-wrap:anywhere}
.wt-footer__nav a[aria-current=page]{font-weight:700}

.wt-masthead{border-bottom:1px solid var(--wt-line);background:color-mix(in srgb,var(--wt-canvas) 94%, var(--wt-accent))}
.wt-masthead__inner,.wt-footer__inner{width:min(1120px,100% - 2rem);margin:0 auto;padding:1rem 0}
.wt-brand{font-size:calc(1.25rem * var(--wt-display-scale));text-decoration:none;color:var(--wt-ink)}
.wt-nav{list-style:none;display:flex;flex-wrap:wrap;gap:.75rem 1.25rem;margin:.75rem 0 0;padding:0}
.wt-nav a{color:var(--wt-ink);text-decoration:none;font-weight:600}
.wt-nav a[aria-current="page"]{text-decoration:underline;text-decoration-color:var(--wt-accent)}
.wt-subnav{list-style:none;padding:.35rem 0 0 .75rem;margin:0}
.wt-masthead--immersive,.wt-masthead--search{background:transparent;border:none;position:absolute;width:100%;z-index:2}
.wt-masthead--community .wt-brand{text-align:center;width:100%}
.wt-masthead--community .wt-masthead__inner{text-align:center}
.wt-masthead--classic .wt-masthead__utility{font-size:.8rem;color:var(--wt-muted);border-bottom:1px solid var(--wt-line);padding:.35rem 0}
.wt-hero{margin:0 0 2rem}
.wt-hero__grid{display:grid;gap:1.5rem;align-items:center}
@media(min-width:800px){.wt-hero__grid{grid-template-columns:1.1fr .9fr}}
.wt-hero--cinematic{position:relative;padding:0 0 2rem;background:linear-gradient(120deg,color-mix(in srgb,var(--wt-accent) 15%,var(--wt-canvas)),var(--wt-canvas))}
.wt-hero--atlas .wt-hero__copy{max-width:38rem}
.wt-hero--playful .wt-hero__media .wt-ph{border-radius:50%;aspect-ratio:1;width:min(360px,100%);margin-inline:auto}
.wt-hero h1{font-size:calc(2.4rem * var(--wt-display-scale))}
.wt-hero__stack{max-width:42rem;margin:0 auto;text-align:center}
.wt-hero__collage{display:grid;grid-template-columns:1fr 1fr;gap:.75rem;margin-top:1.25rem}
.wt-hero__workspace{display:grid;gap:1rem}
@media(min-width:900px){.wt-hero__workspace{grid-template-columns:160px 1fr 240px}}
.wt-hero__rail ul{list-style:none;margin:0;padding:0;font-size:.9rem}
.wt-hero__rail li{padding:.35rem 0;border-bottom:1px solid var(--wt-line)}
.wt-hero__immersive .wt-ph{min-height:min(48vh,420px);border-radius:0}
.wt-hero__overlay{padding:1.5rem 0;margin-top:-4rem;position:relative}
.wt-hero--cinematic{color:var(--wt-ink)}
.wt-hero__folio-title{font-size:calc(3rem * var(--wt-display-scale))}
.wt-hero__destinations{display:grid;gap:.75rem;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));margin-top:1rem}
.wt-hero__dest{text-align:center;text-decoration:none;color:inherit}
.wt-hero__mosaic{display:grid;gap:.75rem}
@media(min-width:800px){.wt-hero__mosaic{grid-template-columns:1.2fr .8fr .8fr}}
.wt-facts--inline{display:grid;gap:.5rem;margin:0}
@media(min-width:700px){.wt-facts--inline{grid-template-columns:repeat(3,1fr)}}
.wt-facts--inline dt{font-size:.75rem;text-transform:uppercase;color:var(--wt-muted)}
.wt-hero__topics{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:1rem}
.wt-lead{font-size:1.125rem;max-width:42rem}
.wt-hero__actions{display:flex;flex-wrap:wrap;gap:.75rem;margin-top:1rem}
.wt-collection--grid{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}
.wt-collection--list{display:flex;flex-direction:column;gap:.75rem}
.wt-item{display:grid;gap:.75rem}
.wt-collection--list .wt-item{grid-template-columns:160px 1fr}
.wt-item--card-dense{padding:.75rem}
.wt-item--card-tiles{border-radius:var(--wt-radius);background:color-mix(in srgb,var(--wt-accent) 12%, var(--wt-canvas))}
.wt-detail__grid{display:grid;gap:1.5rem}
@media(min-width:800px){.wt-detail__grid{grid-template-columns:1.5fr 1fr}}
.wt-detail__immersive-band .wt-ph{min-height:min(40vh,320px);border-radius:0}
.wt-detail__product-grid{display:grid;gap:1.25rem}
@media(min-width:800px){.wt-detail__product-grid{grid-template-columns:1.4fr 1fr}}
.wt-detail__split{display:grid;gap:1rem;align-items:center}
@media(min-width:800px){.wt-detail__split{grid-template-columns:1fr 1fr}}
.wt-pullquote{font-family:var(--wt-font-display);font-size:1.35rem;border-left:4px solid var(--wt-accent);margin:1rem 0;padding-left:1rem}
.wt-byline{font-style:italic;color:var(--wt-muted)}
.wt-article{max-width:46rem}
.wt-article p{font-size:1.05rem}
.wt-person{display:grid;gap:.5rem;text-align:center}
.wt-person__avatar .wt-ph{width:120px;margin:0 auto;border-radius:50%}
.wt-people{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(180px,1fr))}
.wt-search__bar{display:flex;flex-wrap:wrap;gap:.75rem;align-items:center;margin:.5rem 0 1rem}
.wt-search__input{width:100%;max-width:32rem;padding:.75rem 1rem;border-radius:var(--wt-radius);border:1px solid var(--wt-line);font:inherit}
.wt-resource-list{list-style:none;padding:0;margin:1rem 0;display:grid;gap:.75rem}
.wt-resource-list li{display:grid;gap:.25rem;padding:.85rem 1rem;border:1px solid var(--wt-line);border-radius:var(--wt-radius)}
.wt-campaign__impacts{margin:1rem 0 1.25rem;padding-left:1.25rem}
.wt-information__faq{margin-top:1.5rem;padding-top:1rem;border-top:1px solid var(--wt-line)}
.wt-form label{display:grid;gap:.35rem;margin-bottom:.75rem}
.wt-form input,.wt-form textarea{font:inherit;padding:.5rem;border-radius:var(--wt-radius);border:1px solid var(--wt-line);width:100%}
.wt-footer{margin-top:2rem;border-top:1px solid var(--wt-line);font-size:.9rem}
.wt-ph{width:100%;border-radius:var(--wt-radius)}
.wt-table{width:100%;border-collapse:collapse;margin-top:1rem;font-size:.95rem}
.wt-table th,.wt-table td{border:1px solid var(--wt-line);padding:.5rem .65rem;text-align:left}
.wt-chips{display:flex;flex-wrap:wrap;gap:.5rem;margin:.75rem 0 1rem}
.wt-chip{border:1px solid var(--wt-line);background:var(--wt-canvas);border-radius:999px;padding:.35rem .85rem;font:inherit;cursor:pointer;color:var(--wt-ink)}
.wt-chip.is-active{background:var(--wt-accent);color:var(--wt-accent-ink);border-color:var(--wt-accent)}
.wt-collection--faceted{display:grid;gap:1rem}
/* Filter chips precede the collection; they are not grid cells. */
.wt-collection--cinematic .wt-item:first-child{grid-column:1/-1}
.wt-collection--cinematic .wt-item:first-child .wt-ph{min-height:240px}
.wt-collection--editorial .wt-item{border-left:3px solid var(--wt-accent);padding-left:1rem}
.wt-media-band{margin:1rem 0}
.wt-media-band--cinematic .wt-ph,.wt-media-band--immersive .wt-ph{min-height:min(42vh,360px)}
.wt-breadcrumb{font-size:.9rem;color:var(--wt-muted);margin:.5rem 0 1rem}
.wt-link-rail{border:1px solid var(--wt-line);border-radius:var(--wt-radius);padding:1rem;background:color-mix(in srgb,var(--wt-canvas) 96%, var(--wt-ink))}
.wt-item-row{padding:.75rem 0;border-bottom:1px solid var(--wt-line)}
.wt-skip{position:absolute;left:-9999px;top:auto;width:1px;height:1px;overflow:hidden}
.wt-skip:focus{left:1rem;top:1rem;width:auto;height:auto;padding:.5rem 1rem;background:var(--wt-ink);color:var(--wt-canvas);z-index:10;border-radius:var(--wt-radius)}
.wt-landing__split{display:grid;gap:1.25rem;align-items:center}
@media(min-width:800px){.wt-landing__split{grid-template-columns:1fr 1fr}}
.wt-landing__immersive .wt-ph{min-height:min(44vh,380px)}
.wt-landing__overlay{padding:1rem 0}
.wt-landing__conversion{max-width:36rem}
.wt-landing__proof{display:flex;flex-wrap:wrap;gap:.75rem 1.25rem;margin:1rem 0 0;padding:0;list-style:none;font-size:.9rem;color:var(--wt-muted)}
.wt-article__mag-columns{column-count:1}
@media(min-width:800px){.wt-article__mag-columns{column-count:2;column-gap:2rem}}
.wt-dropcap::first-letter{float:left;font-family:var(--wt-font-display);font-size:3.2rem;line-height:1;margin:.1rem .35rem 0 0}
.wt-people--list{display:flex;flex-direction:column;gap:.75rem}
.wt-people--list .wt-person--list{display:grid;grid-template-columns:72px 1fr;gap:.75rem;align-items:center}
.wt-people--featured-grid{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}
.wt-person__avatar--large .wt-ph{width:140px;margin:0 auto}
.wt-contact__directory{list-style:none;padding:0;margin:1rem 0}
.wt-contact__directory li{display:flex;justify-content:space-between;gap:1rem;padding:.65rem 0;border-bottom:1px solid var(--wt-line)}
.wt-contact__map{min-height:160px;border:1px dashed var(--wt-line);border-radius:var(--wt-radius);display:grid;place-items:center;color:var(--wt-muted);margin:1rem 0}
.wt-form__split{display:grid;gap:1rem}
@media(min-width:800px){.wt-form__split{grid-template-columns:1fr 1.2fr}}
.wt-form fieldset{border:1px solid var(--wt-line);border-radius:var(--wt-radius);margin:0 0 1rem;padding:.75rem}
.wt-calendar__grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:.35rem;margin:1rem 0}
.wt-calendar__day{display:grid;place-items:center;padding:.5rem;border:1px solid var(--wt-line);border-radius:var(--wt-radius);font-size:.85rem}
.wt-calendar__day.is-highlight{background:color-mix(in srgb,var(--wt-accent) 25%, var(--wt-canvas));font-weight:700;cursor:pointer;color:var(--wt-ink)}
.wt-calendar__day[aria-pressed="true"]{outline:2px solid var(--wt-accent);outline-offset:1px}
.wt-calendar__day small{font-size:.7rem}
.wt-calendar__weekday{text-align:center;font-size:.75rem;color:var(--wt-muted)}
.wt-schedule__controls{display:flex;flex-wrap:wrap;align-items:end;gap:.75rem;margin:1rem 0}
.wt-schedule__controls label{display:grid;gap:.25rem}
.wt-schedule__controls select{font:inherit;color:var(--wt-ink);background:var(--wt-canvas);border:1px solid var(--wt-line);padding:.4rem;max-width:100%}
.wt-schedule__list{padding:0;list-style:none;display:grid;gap:.75rem}
.wt-schedule__session{display:grid;gap:.25rem;min-width:0;overflow-wrap:anywhere}
@media(max-width:480px){.wt-calendar__grid{gap:.15rem}.wt-calendar__day{padding:.25rem;font-size:.75rem;min-width:0}}
.wt-collection--tiles{grid-template-columns:repeat(auto-fit,minmax(160px,1fr))}
.wt-collection--tiles .wt-item{text-align:center}
.wt-collection--featured .wt-item:first-child{grid-column:1/-1}
.wt-collection--featured .wt-item:first-child .wt-ph{min-height:200px}
.wt-collection__rest{display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(200px,1fr))}
.wt-comparison--matrix .wt-table{margin-top:1rem}
.wt-comparison__card h3{margin:.25rem 0}
`.trim();
}