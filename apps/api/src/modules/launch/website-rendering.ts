import {
  isInstalledRendererContract,
  renderWebsiteSnapshot,
} from '../../../../../packages/website-renderer/delivery.mjs';
import type { SiteOfferingsInput } from '../../../../../packages/website-renderer/site-renderer.mjs';
import { ApiError } from '../../foundation/errors.js';
import type { SiteMediaObject } from './contracts.js';

import {
  projectWebsiteMedia,
  type DeliveredMedia,
} from './website-media-projection.js';

/** Whether the renderer draws websites made from this template. */
export function isTemplateRendered(contract: Record<string, unknown>): boolean {
  return isInstalledRendererContract(contract);
}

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
  // A mismatch in an authorized media projection is an internal fault,
  // not a tenant-curatable revision problem. Keep the renderer's immutable
  // contract and its validation path unchanged.
  const { media, mediaOrigins } = projectWebsiteMedia(
    snapshot.media,
    delivered,
  );
  try {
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
