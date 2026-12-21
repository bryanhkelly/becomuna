import { escapeHtml } from './util.mjs';
import { LIMITS } from './limits.mjs';

export function hasSearchSection(ctx) {
  const ids = new Set(ctx.page.items ?? []);
  return (ctx.website.items ?? []).slice(0, LIMITS.maxCollectionItems).some(item => ids.has(item.id));
}

export function searchInnerHtml(variant, ctx, { q, hitCount }) {
  const page = ctx.page;
  const title = page.title ?? 'Search';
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