import { escapeHtml } from './util.mjs';
import { relatedDestinations, destinationList } from './content-links.mjs';

/** Landing-specific hero structures (page intent landing). */
export function landingInnerHtml(variant, ctx, blocks) {
  const { title, summary, actions, media } = blocks;
  const eyebrow = escapeHtml(ctx.website.brandConcept ?? 'Invitation');

  switch (variant) {
    case 'conversion':
      return `<section class="wt-landing wt-landing--conversion" aria-labelledby="landing-title">
  <div class="wt-landing__conversion">
    <h1 id="landing-title" class="wt-display">${escapeHtml(title)}</h1>
    <p class="wt-lead">${escapeHtml(summary)}</p>
    ${actions}
    ${destinationList(relatedDestinations(ctx),'wt-landing__proof')}
  </div>
</section>`;
    case 'narrative':
      return `<section class="wt-landing wt-landing--narrative" aria-labelledby="landing-title">
  <p class="wt-eyebrow">${eyebrow}</p>
  <h1 id="landing-title" class="wt-display">${escapeHtml(title)}</h1>
  <div class="wt-landing__narrative">${media}<div>${escapeHtml(summary)}</div></div>
  ${actions}
</section>`;
    case 'split':
      return `<section class="wt-landing wt-landing--split" aria-labelledby="landing-title">
  <div class="wt-landing__split">
    <div><h1 id="landing-title" class="wt-display">${escapeHtml(title)}</h1><p>${escapeHtml(summary)}</p>${actions}</div>
    ${media ? `<figure>${media}</figure>` : ''}
  </div>
</section>`;
    case 'immersive':
    default:
      return `<section class="wt-landing wt-landing--immersive" aria-labelledby="landing-title">
  ${media ? `<div class="wt-landing__immersive">${media}</div>` : ''}
  <div class="wt-landing__overlay">
    <h1 id="landing-title" class="wt-display">${escapeHtml(title)}</h1>
    <p>${escapeHtml(summary)}</p>
    ${actions}
  </div>
</section>`;
  }
}