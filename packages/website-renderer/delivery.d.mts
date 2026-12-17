export type {
  RenderedWebsite,
  WebsiteSnapshot,
  WebsiteMediaBinding,
} from './snapshot.mjs';
import type {
  EmbeddedOfferings,
  SiteOfferingsInput,
} from './site-renderer.mjs';
import type {
  RenderedWebsite,
  WebsiteSnapshot,
  WebsiteMediaBinding,
} from './snapshot.mjs';
export function isInstalledRendererContract(contract: unknown): boolean;
export function renderWebsiteSnapshot(
  snapshot: WebsiteSnapshot,
  options?: {
    mediaOrigins?: readonly string[];
    media?: readonly WebsiteMediaBinding[];
    offerings?: SiteOfferingsInput;
  },
): (RenderedWebsite & { offerings?: EmbeddedOfferings }) | null;
