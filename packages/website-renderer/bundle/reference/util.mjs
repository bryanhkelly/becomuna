export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function slugify(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** @param {unknown} source @param {string} path dot path e.g. page.title */
export function resolvePath(source, path) {
  if (!path) return source;
  let cur = source;
  for (const part of path.split('.')) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = cur[part];
  }
  return cur;
}

export function itemMap(website) {
  const map = new Map();
  for (const item of website.items ?? []) {
    map.set(item.id, item);
  }
  return map;
}

/** Index one validated snapshot. A render owns its index; mutable callers
 * cannot accidentally reuse an index from a different snapshot. */
export function websiteIndex(website) {
  const items = itemMap(website);
  const pages = new Map();
  const destinations = new Map();
  const containing = new Map();
  for (const page of website.pages ?? []) {
    pages.set(page.id, page);
    for (const id of page.items ?? []) {
      if (!containing.has(id)) containing.set(id, []);
      containing.get(id).push(page);
    }
    if (['detail','editorial'].includes(page.intent) && page.items?.[0] && !destinations.has(page.items[0]))
      destinations.set(page.items[0], page);
  }
  return {items,pages,destinations,containing};
}

export function pageItems(page, website, index) {
  const map = index?.items ?? itemMap(website);
  return (page.items ?? []).map((id) => map.get(id)).filter(Boolean);
}

export function firstItem(page, website, kind = null, index) {
  for (const item of pageItems(page, website, index)) {
    if (!kind || item.kind === kind) return item;
  }
  return null;
}