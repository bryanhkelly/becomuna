import { escapeHtml, websiteIndex } from './util.mjs';
import { LIMITS } from './limits.mjs';
import { itemDestination } from './links.mjs';
import { requireWebsiteSpec } from './validate-website.mjs';
import { matchesEntry } from './interactions.mjs';


/** Search the full authorized website inventory before applying the result cap.
 * The caller supplies a resolved published snapshot, never a cross-site index.
 * Destinations come only from that snapshot. */
export function searchWebsite(website, query, { excludePageId } = {}) {
  requireWebsiteSpec(website);
  return searchValidatedWebsite(website, query, excludePageId, websiteIndex(website));
}

function searchValidatedWebsite(website, query, excludePageId, index) {
  if (typeof query !== 'string' || query.length > 160) throw new Error('Invalid website search query');
  const q = query.trim();
  const results = [];
  const seen = new Set();
  const add = (result) => {
    const key = JSON.stringify([result.source, result.recordId]);
    if (seen.has(key) || !matchesEntry({ text: [result.title, result.summary, result.kind].filter(Boolean).join(' ') }, {query:q})) return;
    seen.add(key);
    results.push(result);
  };
  const pages = website.pages.filter(page => page.id !== excludePageId && page.intent !== 'search');
  const allowed = new Set(pages.map(page => page.id));
  for (const page of pages) add({source:'page',recordId:page.id,pageId:page.id, title:page.title, kind:page.intent, summary:page.description ?? ''});
  for (const item of website.items ?? []) {
    const destination = itemDestination(website,item,index);
    const page = destination && allowed.has(destination.id)
      ? destination
      : index.containing.get(item.id)?.find(candidate=>allowed.has(candidate.id));
    if (page) add({source:'item',recordId:item.id,pageId:page.id, title:item.title, kind:item.kind, summary:item.summary ?? ''});
  }
  return {query:q, total:results.length, items:results.slice(0,LIMITS.maxCollectionItems)};
}

/** The host supplies an explicit same-origin GET endpoint. Authored website
 * content cannot set this destination or opt into an operational binding. */
export function bindWebsiteSearch(website, page, input) {
  requireWebsiteSpec(website);
  return bindValidatedWebsiteSearch(website,page,input,websiteIndex(website));
}

/** Internal renderer helper: passed an index of its own validated snapshot. */
export function bindValidatedWebsiteSearch(website, page, input, index) {
  const action = input?.action;
  if (page.intent !== 'search' || typeof action !== 'string' ||
    action.length > 512 || !/^\/(?:[a-zA-Z0-9._~-]+\/)*[a-zA-Z0-9._~-]+$/.test(action) ||
    action.split('/').some(segment => segment === '.' || segment === '..')) {
    throw new Error('Invalid website search binding');
  }
  return {...searchValidatedWebsite(website, input.query, page.id, index), action};
}

export function boundSearchResults(ctx) {
  const {items,total} = ctx.boundSearch;
  if (!items.length) return '<p role="status" class="wt-muted">No matching pages or resources.</p>';
  return `<section class="wt-collection wt-collection--list" aria-label="Search results">${items.map(item => {
    const href = ctx.pageHref(item.pageId);
    return href ? `<article class="wt-item wt-item--rows"><div class="wt-item__body"><h2 class="wt-display"><a href="${href}" data-activity-action="website.content.open">${escapeHtml(item.title)}</a></h2>${item.summary ? `<p class="wt-item__summary">${escapeHtml(item.summary)}</p>` : ''}</div></article>` : '';
  }).join('')}</section>${total > items.length ? `<p class="wt-muted">Showing ${items.length} of ${total} matches. Refine your search for more specific results.</p>` : ''}`;
}

export function hasSearchSection(ctx) {
  const ids = new Set(ctx.page.items ?? []);
  return (ctx.website.items ?? []).slice(0, LIMITS.maxCollectionItems).some(item => ids.has(item.id));
}

export function searchInnerHtml(variant, ctx, { q, hitCount }) {
  const page = ctx.page;
  const title = page.title ?? 'Search';
  if (ctx.boundSearch) {
    const {query, action, total} = ctx.boundSearch;
    return `<section class="wt-search wt-search--${escapeHtml(variant)}" aria-labelledby="search-title">
    <h1 id="search-title" class="wt-display">${escapeHtml(title)}</h1>
    <form method="get" action="${escapeHtml(action)}" data-activity-action="website.search.use" data-activity-trigger="submit">
      <label class="wt-search__label wt-display" for="site-search">Search this site</label>
      <div class="wt-search__bar"><input id="site-search" name="q" class="wt-search__input" type="search" value="${escapeHtml(query)}" maxlength="160" data-activity-action="website.search.use" data-activity-trigger="change" /><button type="submit" class="wt-btn" data-activity-ignore="form-submit-control">Search</button></div>
    </form>
    <p class="wt-muted" role="status">${total} ${total === 1 ? 'match' : 'matches'}</p>
    </section>`;
  }
  const scoped = variant === 'scoped' && hasSearchSection(ctx);
  const scopeLabel = scoped ? 'This section' : 'Entire site';

  return `<section class="wt-search wt-search--${escapeHtml(variant)}" aria-labelledby="search-title">
  <h1 id="search-title" class="wt-display">${escapeHtml(title)}</h1>
  <p class="wt-muted">Search scope: <strong data-wt-scope-label>${escapeHtml(scopeLabel)}</strong> (synthetic site content).</p>
  <label class="wt-search__label wt-display" for="site-search">Search</label>
  <div class="wt-search__bar">
    <input id="site-search" class="wt-search__input" type="search" data-wt-search data-activity-action="website.search.use" data-activity-trigger="change" data-scope="${scoped ? 'section' : 'site'}" value="${escapeHtml(q)}" placeholder="Programs, people, stories…" maxlength="160" disabled />
  </div>
  <p class="wt-muted" role="status" aria-live="polite" data-wt-search-status>${hitCount} available items</p>
  <noscript><p>Interactive search requires JavaScript. All listed items remain available below.</p></noscript>
</section>`;
}