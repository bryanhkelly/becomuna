import { itemDestination } from './links.mjs';
import { escapeHtml, pageItems } from './util.mjs';

export function informationInnerHtml(variant, ctx) {
  const page = ctx.page;
  const title = page.title ?? 'Information';
  const qa = (page.questions ?? []).map(
    (q) => `<details><summary data-activity-action="website.faq.toggle">${escapeHtml(q.question)}</summary><p>${escapeHtml(q.answer)}</p></details>`,
  );

  if (variant === 'faq') {
    return `<section class="wt-information wt-information--faq">
  <h1 class="wt-display">${escapeHtml(title)}</h1>
  ${page.description ? `<p class="wt-lead">${escapeHtml(page.description)}</p>` : ''}
  ${qa.length ? qa.join('') : '<p class="wt-muted" role="status">No questions listed.</p>'}
</section>`;
  }

  const resources = pageItems(page, ctx.website, ctx.websiteIndex);
  const resourceTitle = item => { const dest = itemDestination(ctx.website, item, ctx.websiteIndex); return dest ? `<a href="${ctx.pageHref(dest.id)}" data-activity-action="website.resource.open" data-activity-target="${escapeHtml(dest.id)}">${escapeHtml(item.title)}</a>` : escapeHtml(item.title); };
  const list =
    resources.length > 0
      ? `<ul class="wt-resource-list">${resources.map((r) => `<li><strong>${resourceTitle(r)}</strong><span class="wt-muted">${escapeHtml(r.summary ?? '')}</span></li>`).join('')}</ul>`
      : '<p class="wt-muted">No resources listed.</p>';

  return `<section class="wt-information wt-information--resource">
  <h1 class="wt-display">${escapeHtml(title)}</h1>
  ${page.description ? `<p class="wt-lead">${escapeHtml(page.description)}</p>` : ''}
  ${list}
  ${qa.length ? `<div class="wt-information__faq">${qa.join('')}</div>` : ''}
</section>`;
}