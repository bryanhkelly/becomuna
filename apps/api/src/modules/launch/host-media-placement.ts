import { rasterSize } from '../../foundation/raster-size.js';
import type { SiteMediaObject } from './contracts.js';
import type {
  HostMediaPlacement,
  HostWebsiteDefinition,
} from './host-page-delivery.js';

// The renderer refuses a larger picture.
const maxSide = 8192;
const maxMeasured = 4096;
const retryAfterMs = 30_000;
const pageWaitMs = 3_000;

const placement =
  /^(hero|card|detail|editorial|band|portrait)_(page|item)_([a-z0-9]+(?:-[a-z0-9]+)*)$/;

type Target = Pick<HostMediaPlacement, 'role'> &
  ({ page: string } | { item: string });

/** Where a website picture goes. Its author names the place in the purpose
 * declared with it, `{role}_page_{page}` or `{role}_item_{item}`; `hero` alone
 * is the home page's. The place is kept in the immutable revision with the
 * picture. Any other purpose places nothing. */
export function placementTarget(purpose: string): Target | undefined {
  if (purpose === 'hero') return { role: 'hero', page: 'home' };
  const [, role, kind, id] = placement.exec(purpose) ?? [];
  if (!role || !id) return undefined;
  const target = { role: role as Target['role'] };
  if (kind === 'item') return { ...target, item: id };
  // The renderer draws these two only for an item.
  return role === 'card' || role === 'portrait'
    ? undefined
    : { ...target, page: id };
}

/** Places a published website's pictures and measures them from their
 * verified bytes. A picture that cannot be read is left out, so storage
 * trouble never closes a page. Sizes are kept by digest: they authorize
 * nothing, and each page still names only its own publication's pictures. */
export function createHostMediaPlacements(
  read: (asset: SiteMediaObject) => Promise<{ bytes: Uint8Array }>,
  options: { waitMs?: number; now?: () => number } = {},
) {
  const { waitMs = pageWaitMs, now = Date.now } = options;
  type Size = { width: number; height: number };
  const sizes = new Map<string, Size | null>();
  const failed = new Map<string, number>();
  const pending = new Map<string, Promise<void>>();
  const remember = <T>(map: Map<string, T>, key: string, value: T) => {
    if (map.size >= maxMeasured) {
      const oldest = map.keys().next();
      if (!oldest.done) map.delete(oldest.value);
    }
    map.set(key, value);
  };
  function measure(asset: SiteMediaObject): Promise<void> {
    const key = asset.sha256;
    if (sizes.has(key) || (failed.get(key) ?? 0) > now())
      return Promise.resolve();
    const running = pending.get(key);
    if (running) return running;
    const work = read(asset)
      .then(({ bytes }) => {
        const size = rasterSize(bytes);
        failed.delete(key);
        remember(
          sizes,
          key,
          size &&
            Math.min(size.width, size.height) >= 1 &&
            Math.max(size.width, size.height) <= maxSide
            ? { width: size.width, height: size.height }
            : null,
        );
      })
      .catch(() => remember(failed, key, now() + retryAfterMs))
      .finally(() => pending.delete(key));
    pending.set(key, work);
    return work;
  }

  return async function placements(
    media: readonly SiteMediaObject[],
    website: HostWebsiteDefinition,
    pageId: string,
  ): Promise<HostMediaPlacement[]> {
    const items = new Set((website.items ?? []).map((item) => item.id));
    const chosen = new Map<
      string,
      { asset: SiteMediaObject; target: Target }
    >();
    for (const asset of media) {
      if (asset.source !== 'website') continue;
      const target = placementTarget(asset.purpose);
      if (!target) continue;
      if ('page' in target ? target.page !== pageId : !items.has(target.item))
        continue;
      const place = JSON.stringify(target);
      // Two pictures for one place: the one that names it in full wins.
      if (chosen.has(place) && asset.purpose === 'hero') continue;
      chosen.set(place, { asset, target });
    }
    if (!chosen.size) return [];
    let timer: NodeJS.Timeout | undefined;
    // A slow picture is measured on for the next visit.
    await Promise.race([
      Promise.all([...chosen.values()].map(({ asset }) => measure(asset))),
      new Promise((resolve) => {
        timer = setTimeout(resolve, waitMs);
      }),
    ]);
    clearTimeout(timer);
    return [...chosen.values()].flatMap(({ asset, target }) => {
      const size = sizes.get(asset.sha256);
      return size
        ? [
            {
              ...target,
              ...size,
              assetId: asset.assetId,
              sha256: asset.sha256,
              // No description is recorded with a picture, so it is marked
              // decorative rather than given invented words.
              alt: '',
            },
          ]
        : [];
    });
  };
}
