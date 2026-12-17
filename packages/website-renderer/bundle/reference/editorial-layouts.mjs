import { escapeHtml } from './util.mjs';

/** The article body and media are shared content; variants govern presentation only. */
export function articleInnerHtml(variant, ctx, { art, page, paras }) {
  const title = page.title ?? art?.title ?? 'Story';
  const summary = (art?.summary ?? page.description ?? '').trim();
  const paragraphs = paras.filter(p => p.trim());
  const dek = summary && summary !== paragraphs[0]?.trim() ? `<p class="wt-dek">${escapeHtml(summary)}</p>` : '';
  const media = ctx.blocks?.media ? `<figure class="wt-article__figure">${ctx.blocks.media}</figure>` : '';
  const heading = (className = '') => `<header${className ? ` class="${className}"` : ''}><h1 class="wt-display">${escapeHtml(title)}</h1>${dek}</header>`;
  const body = (className = '', leadClass = '') => `<div${className ? ` class="${className}"` : ''}>${paragraphs.map((p, i) => `<p${i === 0 && leadClass ? ` class="${leadClass}"` : ''}>${escapeHtml(p)}</p>`).join('')}</div>`;

  switch (variant) {
    case 'magazine':
      return `<article class="wt-article wt-article--magazine">${heading('wt-article__mag-header')}${media}${body('wt-article__mag-columns', 'wt-dropcap')}</article>`;
    case 'multimedia':
      return `<article class="wt-article wt-article--multimedia">${heading()}${media}${body('wt-article__body')}</article>`;
    case 'feature':
      return `<article class="wt-article wt-article--feature">${heading()}${media}${body('wt-article__body', 'wt-article__lead')}</article>`;
    case 'longform':
    default:
      return `<article class="wt-article wt-article--longform">${heading()}${media}${body('wt-article__body')}</article>`;
  }
}
