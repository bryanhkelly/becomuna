import { escapeHtml, pageItems } from './util.mjs';

function campaignPoints(ctx) {
  const points = pageItems(ctx.page, ctx.website, ctx.websiteIndex)
    .map((item) => item.summary?.trim() || item.title?.trim())
    .filter(Boolean)
    .slice(0, 3);
  if (!points.length) return '';
  return `<ul class="wt-campaign__impacts">${points.map((point) => `<li>${escapeHtml(point)}</li>`).join('')}</ul>`;
}

export function campaignInnerHtml(variant, ctx, { ctaHref, targetId }) {
  const page = ctx.page;
  const title = page.title ?? 'Campaign';
  const description = page.description ?? '';

  if (variant === 'seasonal') {
    return `<section class="wt-campaign wt-campaign--seasonal">
  <p class="wt-eyebrow">Seasonal</p>
  <h1 class="wt-display">${escapeHtml(title)}</h1>
  ${description ? `<p>${escapeHtml(description)}</p>` : ''}
  ${ctaHref ? `<a class="wt-btn" href="${ctaHref}" data-activity-action="website.campaign.explore"${targetId ? ` data-activity-target="${escapeHtml(targetId)}"` : ''}>Explore seasonal offerings</a>` : ''}
</section>`;
  }

  return `<section class="wt-campaign wt-campaign--impact">
  <h1 class="wt-display">${escapeHtml(title)}</h1>
  ${description ? `<p class="wt-lead">${escapeHtml(description)}</p>` : ''}
  ${campaignPoints(ctx)}
  ${ctaHref ? `<a class="wt-btn" href="${ctaHref}" data-activity-action="website.campaign.explore"${targetId ? ` data-activity-target="${escapeHtml(targetId)}"` : ''}>Learn more</a>` : ''}
</section>`;
}