import { pageForIntent, itemDestination } from './links.mjs';
import { offerHtml } from './offer.mjs';
import { escapeHtml, pageItems } from './util.mjs';

/** The first authored item identifies the detail destination, independent of its kind. */
export function detailContent(page, website, index) {
  const entries = pageItems(page, website, index);
  const primary = entries[0];
  const isRelatedPerson = item => item.kind === 'person' && item.id !== primary?.id;
  const person = typeof primary?.person === 'string'
    ? (website.items ?? []).find(item => item.id === primary.person && isRelatedPerson(item))
    : entries.find(isRelatedPerson);
  return { primary, person, title: page.title ?? primary?.title ?? 'Detail' };
}

export function detailInnerHtml(variant, ctx, blocks) {
  const { primary, person, title, pageHref } = blocks;
  const target = pageForIntent(ctx.website, ['form', 'contact'], ctx.page.id);
  const href = target && pageHref?.(target.id);
  const cta = href ? `<div class="wt-detail__actions"><a class="wt-btn" href="${href}" data-activity-action="website.detail.inquire" data-activity-target="${escapeHtml(target.id)}">${target.intent === 'form' ? 'Request information' : 'Contact us'}</a></div>` : '';
  const summary = (primary?.summary ?? ctx.page.description ?? '').trim();
  const paragraphs = (primary?.body ?? []).filter(p => p.trim());
  const intro = summary && summary !== paragraphs[0]?.trim() ? `<p class="wt-lead">${escapeHtml(summary)}</p>` : '';
  const description = paragraphs.map(p => `<p>${escapeHtml(p)}</p>`).join('');
  const duration = Number.isFinite(primary?.durationMinutes) && primary.durationMinutes > 0
    ? `<dl class="wt-detail__facts"><div><dt>Duration</dt><dd>${escapeHtml(primary.durationMinutes)} min</dd></div></dl>` : '';
  // Only an offer supplied by the operational binding is shown; without one the page makes no claim.
  const offer = primary ? offerHtml(primary) : '';
  const heading = `<h1 class="wt-display">${escapeHtml(title)}</h1>`;
  const copy = `<div class="wt-detail__copy">${heading}${intro}${duration}${description}${offer}${cta}</div>`;
  const media = blocks.media ? `<figure class="wt-detail__media">${blocks.media}</figure>` : '';
  const profile = person && person.id !== primary?.id ? itemDestination(ctx.website, person, ctx.websiteIndex) : null;
  const profileHref = profile && profile.id !== ctx.page.id && pageHref?.(profile.id);
  const personCard = person && person.id !== primary?.id
    ? `<div class="wt-detail__person"><h2 class="wt-display">${profileHref ? `<a href="${profileHref}" data-activity-action="website.directory.open" data-activity-target="${escapeHtml(profile.id)}">${escapeHtml(person.title)}</a>` : escapeHtml(person.title)}</h2>${person.summary?.trim() ? `<p>${escapeHtml(person.summary)}</p>` : ''}</div>` : '';
  const support = media || personCard ? `<div class="wt-detail__support">${media}${personCard}</div>` : '';
  const section = (name, content) => `<section class="wt-detail wt-detail--${name}">${content}</section>`;

  switch (variant) {
    case 'immersive':
      return section('immersive', `${media ? `<div class="wt-detail__immersive-band">${media}</div>` : ''}<div class="wt-detail__immersive-copy">${copy}${personCard}</div>`);
    case 'product':
      return section('product', `<div class="wt-detail__product-grid">${copy}${support ? `<div class="wt-card wt-detail__sku">${media}${personCard}</div>` : ''}</div>`);
    case 'split':
      return section('split', `<div class="wt-detail__split">${copy}${support}</div>`);
    case 'editorial':
      return section('editorial', `${copy}${support}`);
    case 'structured':
    default:
      return section('structured', `<div class="wt-detail__grid">${copy}${support}</div>`);
  }
}
