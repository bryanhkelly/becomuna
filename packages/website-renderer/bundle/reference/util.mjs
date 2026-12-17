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

export function pageItems(page, website) {
  const map = itemMap(website);
  return (page.items ?? []).map((id) => map.get(id)).filter(Boolean);
}

export function firstItem(page, website, kind = null) {
  for (const item of pageItems(page, website)) {
    if (!kind || item.kind === kind) return item;
  }
  return null;
}