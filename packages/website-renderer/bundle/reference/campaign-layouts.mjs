import { escapeHtml } from './util.mjs';

export function campaignInnerHtml(variant, ctx, { ctaHref, targetId }) {
  const page = ctx.page;
  const title = page.title ?? 'Campaign';
  const description = page.description ?? 'Illustrative invitation with a single clear action.';

  if (variant === 'seasonal') {
    return `<section class="wt-campaign wt-campaign--seasonal">
  <p class="wt-eyebrow">Seasonal</p>
  <h1 class="wt-display">${escapeHtml(title)}</h1>
  <p>${escapeHtml(description)}</p>
  ${ctaHref ? `<a class="wt-btn" href="${ctaHref}" data-activity-action="website.campaign.explore"${targetId ? ` data-activity-target="${escapeHtml(targetId)}"` : ''}>Explore seasonal offerings</a>` : ''}
</section>`;
  }

  return `<section class="wt-campaign wt-campaign--impact">
  <h1 class="wt-display">${escapeHtml(title)}</h1>
  <p class="wt-lead">${escapeHtml(description)}</p>
  <ul class="wt-campaign__impacts">
    <li>Illustrative community outcome</li>
    <li>Participation pathway</li>
    <li>No fabricated statistics</li>
  </ul>
  ${ctaHref ? `<a class="wt-btn" href="${ctaHref}" data-activity-action="website.campaign.explore"${targetId ? ` data-activity-target="${escapeHtml(targetId)}"` : ''}>Learn more</a>` : ''}
</section>`;
}