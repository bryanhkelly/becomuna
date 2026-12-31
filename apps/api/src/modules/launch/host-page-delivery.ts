import { ApiError } from '../../foundation/errors.js';
import type { SiteMediaObject, SiteMediaSigner } from './contracts.js';
import type { createHostInquiryBridge } from './host-inquiry-bridge.js';
import { readHostMedia } from './host-media-delivery.js';
import { projectHostSchedule } from './host-schedule-projection.js';
import type { PublicEventRow } from './repository.js';
import type { SiteOfferingsInput } from '../../../../../packages/website-renderer/site-renderer.mjs';

type Item = { id: string; kind: string; title: string; summary?: string };
type Page = {
  id: string;
  intent: string;
  title: string;
  items?: string[];
  offerings?: string;
  inquiryFormId?: string;
  footerNavigation?: boolean;
};
export type HostWebsiteDefinition = {
  id: string;
  pages: Page[];
  items?: Item[];
};
type Definition = {
  pack: Record<string, unknown>;
  brand: Record<string, unknown>;
  website: HostWebsiteDefinition;
};
type Snapshot = {
  template_contract: Record<string, unknown>;
  brand_tokens: Record<string, unknown>;
  content: Record<string, unknown>;
  media: SiteMediaObject[];
};
export type HostPageSource = {
  snapshot: Snapshot;
  offerings?: SiteOfferingsInput;
  events: readonly PublicEventRow[];
} & (
  | { visibility: 'published'; publicationId: string }
  | { visibility: 'preview'; expiresAt: Date }
);
export type HostMediaPlacement = {
  assetId: string;
  sha256: string;
  role: 'hero' | 'card' | 'detail' | 'editorial' | 'band' | 'portrait';
  width: number;
  height: number;
  alt: string;
  focalPoint?: { x: number; y: number };
} & ({ page: string; item?: never } | { item: string; page?: never });
type Inquiry = NonNullable<
  Awaited<ReturnType<ReturnType<typeof createHostInquiryBridge>['issue']>>
>;
type HostBindings = {
  media?: (Omit<HostMediaPlacement, 'assetId' | 'sha256'> & { src: string })[];
  schedules?: ReturnType<typeof projectHostSchedule>['schedules'];
  inquiries?: (Inquiry & { pageId: string })[];
};
export type HostRenderInput = Definition & {
  visibility: HostPageSource['visibility'];
  publicationId?: string;
  pageId: string;
  pageBase: string;
  hostOrigin?: string;
  searchQuery?: string;
  hostBindings?: HostBindings;
};
/** What a page can do for a visitor, whatever kind of page it is called. */
export type PageAbilities = {
  search: boolean;
  inquiry: boolean;
  schedule: boolean;
};
type Dependencies = {
  resolvePublic: (hostname: string) => Promise<HostPageSource>;
  resolvePreview: (token: string) => Promise<HostPageSource>;
  resolveMedia: (hostname: string) => Promise<readonly SiteMediaObject[]>;
  // The release integration supplies the exact verified contract binder and
  // one release-local host page cache. Do not infer a renderer from tenant data.
  bindSnapshot: (snapshot: Snapshot) => Definition;
  bindOfferings: (input: SiteOfferingsInput) => Item[];
  render: (input: HostRenderInput) => { html: string };
  /** Read from the parts a page is made of, by a renderer that accepts the
   * values for such a page. The pinned renderer accepts them only by the
   * page's intent, so without this the intent decides. */
  pageAbilities?: (definition: Definition, pageId: string) => PageAbilities;
  inquiry: Pick<ReturnType<typeof createHostInquiryBridge>, 'issue'>;
  // Geometry comes from verified bytes and the place from the published
  // revision, never from the visitor's request.
  placements?: (
    media: readonly SiteMediaObject[],
    website: HostWebsiteDefinition,
    pageId: string,
  ) => Promise<readonly HostMediaPlacement[]>;
  signMedia?: SiteMediaSigner;
};
// The host renderer contract and its HTML search field both use 160.
const maxSearchQueryLength = 160;
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const includedAddress = /^[a-z0-9]+(?:-[a-z0-9]+)*--[a-z0-9]+(?:-[a-z0-9]+)*$/;
const assetIdPattern =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const digestPattern = /^[a-f0-9]{64}$/;

function unavailable(): ApiError {
  return new ApiError(404, 'not_found', 'This website page is unavailable.');
}

function publicBase(hostname: string) {
  if (
    hostname.length < 4 ||
    hostname.length > 253 ||
    !(
      includedAddress.test(hostname) ||
      (hostname.includes('.') &&
        hostname.split('.').every((part) => label.test(part)))
    )
  )
    throw unavailable();
  return '/public/websites/' + hostname;
}

function checkedOrigin(origin: string) {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw unavailable();
  }
  if (url.protocol !== 'https:' || url.origin !== origin) throw unavailable();
  return url.origin;
}

const abilitiesOf = ({ intent }: Page): PageAbilities => ({
  search: intent === 'search',
  inquiry: intent === 'form',
  schedule: intent === 'schedule',
});

/** Operational offering data is never persisted into the authored revision.
 * Preserve authored identities and bounded inventories. Keep a governed
 * action even when a detail page cannot be added. */
function withOfferings(definition: Definition, offerings: Item[]): Definition {
  const { website } = definition;
  if (!website.pages.some((page) => page.offerings === 'open-registration'))
    return definition;
  const existing = new Set((website.items ?? []).map((item) => item.id));
  const pageIds = new Set(website.pages.map((page) => page.id));
  const items: Item[] = [];
  const details: Page[] = [];
  for (const item of offerings) {
    if (existing.has(item.id) || existing.size >= 4096) continue;
    existing.add(item.id);
    items.push(item);
    if (website.pages.length + details.length < 256 && !pageIds.has(item.id)) {
      pageIds.add(item.id);
      details.push({
        id: item.id,
        intent: 'detail',
        title: item.title,
        items: [item.id],
        footerNavigation: false,
      });
    }
  }
  return {
    ...definition,
    website: {
      ...website,
      items: [...items, ...(website.items ?? [])],
      pages: [
        ...website.pages.map((page) =>
          page.offerings === 'open-registration'
            ? {
                ...page,
                items: [...items.map((item) => item.id), ...(page.items ?? [])],
              }
            : page,
        ),
        ...details,
      ],
    },
  };
}

function mediaBindings(
  placements: readonly HostMediaPlacement[],
  authorized: readonly SiteMediaObject[],
  base: string,
): HostBindings['media'] {
  return placements.flatMap(({ assetId, sha256, ...placement }) => {
    if (
      !assetIdPattern.test(assetId) ||
      !digestPattern.test(sha256) ||
      !authorized.some(
        (asset) => asset.assetId === assetId && asset.sha256 === sha256,
      )
    )
      return [];
    return [{ ...placement, src: base + '/media/' + assetId + '/' + sha256 }];
  });
}

const headers = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'self'",
};

/** Host delivery. Every request resolves the authorized source before any render/cache call.
 * Preview grants never issue live inquiry tokens or public media URLs.
 * Routes must enforce public rate limits and obtain hostOrigin from trusted
 * routing configuration, never a forwarded header or authorable website. */
export function createHostPageDelivery(dependencies: Dependencies) {
  async function deliver(
    source: HostPageSource,
    pageId: string,
    pageBase: string,
    searchQuery: string | undefined,
    publicRequest?: { hostname: string; base: string; origin: string },
  ) {
    if (
      !slug.test(pageId) ||
      pageId.length > 128 ||
      (searchQuery?.length ?? 0) > maxSearchQueryLength
    )
      throw unavailable();
    let definition = dependencies.bindSnapshot(source.snapshot);
    if (
      source.offerings &&
      definition.website.pages.some(
        (page) => page.offerings === 'open-registration',
      )
    ) {
      definition = withOfferings(
        definition,
        dependencies.bindOfferings(source.offerings),
      );
    }
    const page = definition.website.pages.find(
      (candidate) => candidate.id === pageId,
    );
    if (!page) throw unavailable();
    const abilities =
      dependencies.pageAbilities?.(definition, pageId) ?? abilitiesOf(page);
    const hostBindings: HostBindings = {};
    if (source.visibility === 'published' && publicRequest) {
      if (abilities.schedule) {
        const projection = projectHostSchedule(
          [pageId],
          definition.website.items ?? [],
          source.events,
        );
        definition = {
          ...definition,
          website: { ...definition.website, items: projection.items },
        };
        hostBindings.schedules = projection.schedules;
      }
      if (abilities.inquiry) {
        const inquiry = await dependencies.inquiry.issue(
          publicRequest.hostname,
          source.publicationId,
          page.inquiryFormId,
        );
        if (inquiry) hostBindings.inquiries = [{ pageId, ...inquiry }];
      }
      if (dependencies.placements) {
        const media = mediaBindings(
          await dependencies.placements(
            source.snapshot.media,
            definition.website,
            pageId,
          ),
          source.snapshot.media,
          publicRequest.base,
        );
        if (media?.length) hostBindings.media = media;
      }
    }
    if (
      source.visibility === 'preview' &&
      (!Number.isFinite(source.expiresAt.getTime()) ||
        source.expiresAt.getTime() <= Date.now())
    )
      throw unavailable();
    const result = dependencies.render({
      ...definition,
      visibility: source.visibility,
      ...(source.visibility === 'published'
        ? { publicationId: source.publicationId }
        : {}),
      pageId,
      pageBase,
      ...(publicRequest ? { hostOrigin: publicRequest.origin } : {}),
      ...(abilities.search && searchQuery ? { searchQuery } : {}),
      ...(Object.keys(hostBindings).length ? { hostBindings } : {}),
    });
    return {
      html: result.html,
      headers: {
        ...headers,
        ...(source.visibility === 'preview'
          ? { 'X-Robots-Tag': 'noindex, nofollow' }
          : {}),
      },
    };
  }
  return {
    async publicPage(
      hostname: string,
      pageId: string,
      origin: string,
      searchQuery?: string,
    ) {
      const base = publicBase(hostname);
      const checked = checkedOrigin(origin);
      const source = await dependencies.resolvePublic(hostname);
      if (source.visibility !== 'published') throw unavailable();
      return deliver(source, pageId, base + '/pages', searchQuery, {
        hostname,
        base,
        origin: checked,
      });
    },
    async previewPage(token: string, pageId: string, searchQuery?: string) {
      // The HTTP owner must carry the grant in a protected header or a
      // scoped preview session. Never serialize the bearer in a page URL.
      if (!/^[A-Za-z0-9_-]{32,512}$/.test(token)) throw unavailable();
      const source = await dependencies.resolvePreview(token);
      if (source.visibility !== 'preview') throw unavailable();
      return deliver(
        source,
        pageId,
        '/public/website-preview/pages',
        searchQuery,
      );
    },
    async publicMedia(hostname: string, assetId: string, digest: string) {
      publicBase(hostname);
      if (!dependencies.signMedia) throw unavailable();
      const media = await dependencies.resolveMedia(hostname);
      return readHostMedia(media, assetId, digest, dependencies.signMedia);
    },
  };
}
