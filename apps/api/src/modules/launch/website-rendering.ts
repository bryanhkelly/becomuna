import { URL } from 'node:url';
import {
  isInstalledRendererContract,
  renderWebsiteSnapshot,
} from '../../../../../packages/website-renderer/delivery.mjs';
import type { SiteOfferingsInput } from '../../../../../packages/website-renderer/site-renderer.mjs';
import { ApiError } from '../../foundation/errors.js';
import type { SiteMediaObject } from './contracts.js';

type DeliveredMedia = Omit<SiteMediaObject, 'organizationId' | 'sha256'> & {
  url: string;
  expiresInSeconds: number;
};

/**
 * The SQL resolver is the authority for the exact revision, template, brand
 * and deliverable media. The renderer never chooses a tenant, signs a URL
 * or reads private material. Both preview and published readback use this.
 */
export function projectRenderedWebsite(
  snapshot: {
    template_contract: Record<string, unknown>;
    brand_tokens: Record<string, unknown>;
    content: Record<string, unknown>;
    media: SiteMediaObject[];
  },
  delivered: DeliveredMedia[],
  offerings?: SiteOfferingsInput,
): Record<string, unknown> | null {
  if (!isInstalledRendererContract(snapshot.template_contract)) {
    const kind = snapshot.template_contract['kind'];
    if (typeof kind === 'string' && kind.startsWith('becomuna-website-pack/')) {
      throw new ApiError(
        422,
        'invalid_precondition',
        'The pinned website renderer or revision is unavailable.',
      );
    }
    return null;
  }
  try {
    const media = delivered.map((item) => {
      const originals = snapshot.media.filter(
        (source) =>
          source.source === item.source &&
          source.purpose === item.purpose &&
          source.assetId === item.assetId &&
          source.contentType === item.contentType &&
          source.size === item.size,
      );
      if (originals.length !== 1 || !originals[0]) {
        throw new Error('Authorized media projection mismatch');
      }
      return { ...item, sha256: originals[0].sha256 };
    });
    // URLs come only from the configured trusted SiteMediaSigner. Do not
    // accept an origin from the stored definition or any HTTP input.
    const mediaOrigins = [
      ...new Set(media.map((item) => new URL(item.url).origin)),
    ];
    const renderedWebsite = renderWebsiteSnapshot(
      {
        templateContract: snapshot.template_contract,
        brandTokens: snapshot.brand_tokens,
        content: snapshot.content,
      },
      { media, mediaOrigins, ...(offerings ? { offerings } : {}) },
    );
    if (!renderedWebsite) throw new Error('Renderer binding unavailable');
    return { renderedWebsite };
  } catch {
    throw new ApiError(
      422,
      'invalid_precondition',
      'The pinned website renderer or revision is unavailable.',
    );
  }
}
