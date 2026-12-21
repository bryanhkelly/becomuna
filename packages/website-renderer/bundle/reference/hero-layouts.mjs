import { escapeHtml } from './util.mjs';
import { topicDestinations, relatedDestinations, contentFacts, destinationList } from './content-links.mjs';

export function heroInnerHtml(variant, ctx, { media, secondaryMedia, title, summary, secondary, actions }) {
  const { website } = ctx;
  const eyebrow = escapeHtml(website.brandConcept ?? 'Welcome');
  const topics = topicDestinations(ctx);
  const related = relatedDestinations(ctx);
  const facts = contentFacts(ctx);

  switch (variant) {
    case 'community':
      return `<section class="wt-hero wt-hero--community wt-hero--warm" aria-labelledby="hero-title">
  <div class="wt-hero__stack">
    <p class="wt-eyebrow">${eyebrow}</p>
    <h1 id="hero-title" class="wt-display">${escapeHtml(title)}</h1>
    <p class="wt-lead">${escapeHtml(summary)}</p>
    ${actions}
    ${media || secondaryMedia ? `<div class="wt-hero__collage">${media}${secondaryMedia || ''}</div>` : ''}
  </div>
</section>`;
    case 'modern':
      return `<section class="wt-hero wt-hero--modern wt-hero--workspace" aria-labelledby="hero-title">
  <div class="wt-hero__workspace">
    ${topics.length ? `<nav class="wt-hero__rail" aria-label="Explore">${destinationList(topics)}</nav>` : ''}
    <div class="wt-hero__copy">
      <p class="wt-eyebrow">${eyebrow}</p>
      <h1 id="hero-title" class="wt-display">${escapeHtml(title)}</h1>
      <p class="wt-lead">${escapeHtml(summary)}</p>
      ${actions}
    </div>
    ${media ? `<figure class="wt-hero__media">${media}</figure>` : ''}
  </div>
</section>`;
    case 'atlas':
      return `<section class="wt-hero wt-hero--atlas wt-hero--discovery" aria-labelledby="hero-title">
  <div class="wt-hero__copy">
    <h1 id="hero-title" class="wt-display">${escapeHtml(title)}</h1>
    ${website.pages?.find(p => p.intent === 'search') ? `<a class="wt-btn" href="${ctx.pageHref(website.pages.find(p => p.intent === 'search').id)}" data-activity-action="website.hero.search" data-activity-target="${escapeHtml(website.pages.find(p => p.intent === 'search').id)}">Search programs, people and stories</a>` : actions}
    <p class="wt-lead">${escapeHtml(summary)}</p>
  </div>
  ${topics.length ? `<nav aria-label="Explore topics">${destinationList(topics,'wt-hero__topics')}</nav>` : ''}
</section>`;
    case 'summit':
      return `<section class="wt-hero wt-hero--summit wt-hero--cinematic" aria-labelledby="hero-title">
  ${media ? `<div class="wt-hero__immersive">${media}</div>` : ''}
  <div class="wt-hero__overlay">
    <p class="wt-eyebrow">${eyebrow}</p>
    <h1 id="hero-title" class="wt-display">${escapeHtml(title)}</h1>
    <p class="wt-lead">${escapeHtml(summary)}</p>
    ${actions}
  </div>
</section>`;
    case 'folio':
      return `<section class="wt-hero wt-hero--folio wt-hero--typographic" aria-labelledby="hero-title">
  <p class="wt-eyebrow">${eyebrow}</p>
  <h1 id="hero-title" class="wt-display wt-hero__folio-title">${escapeHtml(title)}</h1>
  <p class="wt-lead">${escapeHtml(summary)}</p>
  ${secondary ? `<p class="wt-muted"><em>${escapeHtml(secondary.title)}</em></p>` : ''}
  ${actions}
</section>`;
    case 'focus':
      return `<section class="wt-hero wt-hero--focus wt-hero--offering" aria-labelledby="hero-title">
  <div class="wt-hero__grid">
    <div class="wt-hero__copy">
      <p class="wt-eyebrow">${eyebrow}</p>
      <h1 id="hero-title" class="wt-display">${escapeHtml(title)}</h1>
      <p class="wt-lead">${escapeHtml(summary)}</p>
      ${actions}
    </div>
    ${facts.length ? `<dl class="wt-facts wt-facts--inline">${facts.map(([label,value])=>`<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl>` : ''}
  </div>
</section>`;
    case 'commons':
      return `<section class="wt-hero wt-hero--commons wt-hero--hub" aria-labelledby="hero-title">
  <h1 id="hero-title" class="wt-display">${escapeHtml(title)}</h1>
  <p class="wt-lead">${escapeHtml(summary)}</p>
  <div class="wt-hero__destinations">
    ${(website.pages ?? []).filter(p => ['collection','directory','information','contact','category'].includes(p.intent)).slice(0, 4).map(p => `<a class="wt-card wt-hero__dest" href="${ctx.pageHref(p.id)}" data-activity-action="website.hero.destination" data-activity-target="${escapeHtml(p.id)}">${escapeHtml(p.title)}</a>`).join('') || actions}
  </div>
</section>`;
    case 'bright':
      return `<section class="wt-hero wt-hero--bright wt-hero--playful" aria-labelledby="hero-title">
  <div class="wt-hero__grid wt-hero__grid--bright">
    <div class="wt-hero__copy">
      <p class="wt-eyebrow">${eyebrow}</p>
      <h1 id="hero-title" class="wt-display">${escapeHtml(title)}</h1>
      <p class="wt-lead">${escapeHtml(summary)}</p>
      ${actions}
    </div>
    ${media ? `<figure class="wt-hero__media wt-hero__media--round">${media}</figure>` : ''}
  </div>
</section>`;
    case 'classic':
      return `<section class="wt-hero wt-hero--classic wt-hero--institutional" aria-labelledby="hero-title">
  <p class="wt-eyebrow">${eyebrow}</p>
  <h1 id="hero-title" class="wt-display">${escapeHtml(title)}</h1>
  <p class="wt-lead">${escapeHtml(summary)}</p>
  ${actions}
  ${related.length ? `<div class="wt-hero__pillars wt-grid wt-grid--3">${related.map(item=>`<article class="wt-pillar"><h2 class="wt-display"><a href="${item.href}" data-activity-action="website.related.navigate">${escapeHtml(item.label)}</a></h2>${item.description ? `<p>${escapeHtml(item.description)}</p>` : ''}</article>`).join('')}</div>` : ''}
</section>`;
    case 'campus':
      return `<section class="wt-hero wt-hero--campus wt-hero--mosaic" aria-labelledby="hero-title">
  <div class="wt-hero__mosaic">
    <div class="wt-hero__copy">
      <p class="wt-eyebrow">${eyebrow}</p>
      <h1 id="hero-title" class="wt-display">${escapeHtml(title)}</h1>
      <p>${escapeHtml(summary)}</p>
      ${actions}
    </div>
    ${media ? `<figure>${media}</figure>` : ''}
    ${secondaryMedia ? `<figure>${secondaryMedia}</figure>` : ''}
  </div>
</section>`;
    case 'heritage':
    default:
      return `<section class="wt-hero wt-hero--${escapeHtml(variant)} wt-hero--editorial" aria-labelledby="hero-title">
  <div class="wt-hero__grid wt-hero__grid--heritage">
    <div class="wt-hero__copy">
      <p class="wt-eyebrow">${eyebrow}</p>
      <h1 id="hero-title" class="wt-display">${escapeHtml(title)}</h1>
      <p class="wt-lead">${escapeHtml(summary)}</p>
      ${actions}
    </div>
    ${media ? `<figure class="wt-hero__media">${media}</figure>` : ''}
  </div>
</section>`;
  }
}