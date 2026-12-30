import { itemDestination } from './links.mjs';
import { escapeHtml } from './util.mjs';

export function comparisonInnerHtml(variant, ctx, { cols, facts, factRows }) {
  const page = ctx.page;
  const title = item => { const dest = itemDestination(ctx.website, item, ctx.websiteIndex); return dest ? `<a href="${ctx.pageHref(dest.id)}" data-activity-action="website.comparison.open" data-activity-target="${escapeHtml(dest.id)}">${escapeHtml(item.title)}</a>` : escapeHtml(item.title); };
  if (variant === 'matrix') {
    return `<section class="wt-comparison wt-comparison--matrix">
  <h1 class="wt-display">${escapeHtml(page.title ?? 'Compare options')}</h1>
  ${page.description ? `<p class="wt-lead">${escapeHtml(page.description)}</p>` : ''}
  ${factRows || `<p class="wt-muted">No comparison attributes supplied.</p>`}
  ${cols.length ? `<div class="wt-comparison__matrix-cards wt-grid wt-grid--3">
    ${cols.map((c) => `<article class="wt-card"><h2>${title(c)}</h2><p class="wt-muted">${escapeHtml(c.summary ?? '')}</p></article>`).join('')}
  </div>` : '<p class="wt-muted" role="status">No options listed.</p>'}
</section>`;
  }
  return `<section class="wt-comparison wt-comparison--cards">
  <h1 class="wt-display">${escapeHtml(page.title ?? 'Compare options')}</h1>
  <h2 class="wt-sr">Side by side summary</h2>
  ${cols.length ? `<div class="wt-comparison__cards wt-grid" >
    ${cols.map((c) => `<article class="wt-card wt-comparison__card"><h3 class="wt-display">${title(c)}</h3>${c.summary ? `<p>${escapeHtml(c.summary)}</p>` : ''}</article>`).join('')}
  </div>` : '<p class="wt-muted" role="status">No options listed.</p>'}
  ${facts.length ? factRows : ''}
</section>`;
}