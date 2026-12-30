export function staticPageFile(pageId) {
  if (typeof pageId !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(pageId) || pageId === 'index') {
    throw new Error('Unsafe or reserved page id: ' + pageId);
  }
  return pageId === 'home' ? 'index.html' : pageId + '.html';
}

export function pageForIntent(website, intents, excludeId = null) {
  for (const intent of intents) {
    const page = (website.pages ?? []).find(p => p.intent === intent && p.id !== excludeId);
    if (page) return page;
  }
  return null;
}

export function itemDestination(website, item, index) {
  if (!item?.id) return null;
  if (index) return index.destinations.get(item.id) ?? null;
  return (website.pages ?? []).find(p => ['detail', 'editorial'].includes(p.intent) && p.items?.[0] === item.id) ?? null;
}

/** A host-owned base path, never authored by a tenant. No protocol,
 * query, fragment, escape, or dot-segment can redirect public delivery. */
export function isHostPageBase(value) {
  return typeof value === 'string' && value.length <= 512 &&
    (value === '/' || /^\/(?:[a-zA-Z0-9._~-]+\/)*[a-zA-Z0-9._~-]+$/.test(value)) &&
    !value.split('/').some(segment => segment === '.' || segment === '..');
}

export function createPageLinker({ website, pack, brand, mode = 'query', viewport = 1280, pageBase }) {
  if (mode === 'host' && !isHostPageBase(pageBase)) throw new Error('Invalid host page base');
  const pages = new Set((website.pages ?? []).map(p => p.id));
  for (const id of pages) staticPageFile(id);
  return function pageHref(pageId) {
    if (!pages.has(pageId)) return null;
    if (mode === 'static') return staticPageFile(pageId);
    if (mode === 'host') return (pageBase === '/' ? '' : pageBase) + '/' + pageId;
    if (mode === 'site-path' && pack && brand) {
      return '/site/' + [pack.id, website.id, brand.id, pageId].map(encodeURIComponent).join('/') + (viewport !== 1280 ? '?viewport=' + encodeURIComponent(viewport) : '');
    }
    return '?' + new URLSearchParams({ page: pageId, ...(pack ? { pack: pack.id } : {}), website: website.id, ...(brand ? { brand: brand.id } : {}), viewport: String(viewport) }).toString().replaceAll('&', '&amp;');
  };
}
