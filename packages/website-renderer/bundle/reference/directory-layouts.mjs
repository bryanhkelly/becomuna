import { escapeHtml } from './util.mjs';

export function peopleGridInnerHtml(variant, people, mediaForItem, itemHref = () => null) {
  // The page's own title and welcome stand alone until someone is listed.
  if (!people.length) return '';
  const cards = people.map((p) => {
    const avatar = mediaForItem(p);
    const href = itemHref(p);
    const title = href ? `<a href="${href}" data-activity-action="website.directory.open">${escapeHtml(p.title)}</a>` : escapeHtml(p.title);
    if (variant === 'portrait') {
      return `<article class="wt-person wt-person--portrait">
        ${avatar ? `<div class="wt-person__avatar wt-person__avatar--large">${avatar}</div>` : ''}
        <h2 class="wt-display">${title}</h2>
        <p>${escapeHtml(p.summary ?? '')}</p>
      </article>`;
    }
    if (variant === 'list') {
      return `<article class="wt-person wt-person--list">
        ${avatar ? `<div class="wt-person__avatar">${avatar}</div>` : ''}
        <div><h2 class="wt-display">${title}</h2><p class="wt-muted">${escapeHtml(p.summary ?? '')}</p></div>
      </article>`;
    }
    if (variant === 'featured') {
      return `<article class="wt-person wt-person--featured wt-card">
        ${avatar ? `<div class="wt-person__avatar">${avatar}</div>` : ''}
        <h2 class="wt-display">${title}</h2>
        <p>${escapeHtml(p.summary ?? '')}</p>
      </article>`;
    }
  if (variant === 'grouped') {
      return `<article class="wt-person wt-person--grouped">
        <h2 class="wt-display">${title}</h2>
        <p class="wt-muted">${escapeHtml(p.summary ?? '')}</p>
      </article>`;
    }
    return `<article class="wt-person wt-person--${escapeHtml(variant)}">
      ${avatar ? `<div class="wt-person__avatar">${avatar}</div>` : ''}
      <h2 class="wt-display">${title}</h2>
      <p>${escapeHtml(p.summary ?? '')}</p>
    </article>`;
  });

  const layout =
    variant === 'list'
      ? 'wt-people wt-people--list'
      : variant === 'featured'
        ? 'wt-people wt-people--featured-grid'
        : variant === 'grouped'
          ? 'wt-people wt-people--grouped'
          : 'wt-people wt-people--grid';
  return `<section class="${layout}">${cards.join('')}</section>`;
}