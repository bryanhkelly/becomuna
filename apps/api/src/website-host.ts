import { randomBytes } from 'node:crypto';
import {
  bindHostOfferings,
  bindHostSnapshot,
  renderHostPage,
} from '../../../packages/website-renderer/site-renderer.mjs';
import type { Database } from './foundation/database.js';
import { ApiError } from './foundation/errors.js';
import { createSchoolOperationsService } from './modules/sis/school-operations-service.js';
import type { SiteMediaSigner } from './modules/launch/contracts.js';
import { createHostInquiryBridge } from './modules/launch/host-inquiry-bridge.js';
import { readHostMedia } from './modules/launch/host-media-delivery.js';
import { createHostMediaPlacements } from './modules/launch/host-media-placement.js';
import { createHostPageDelivery } from './modules/launch/host-page-delivery.js';
import { createLaunchService } from './modules/launch/service.js';

type Renderer = Pick<
  Parameters<typeof createHostPageDelivery>[0],
  'bindSnapshot' | 'bindOfferings' | 'render' | 'placements'
>;

/** The pinned renderer. A website made another way has no host pages. */
const pinnedRenderer: Renderer = {
  bindSnapshot(snapshot) {
    const definition = bindHostSnapshot({
      templateContract: snapshot.template_contract,
      brandTokens: snapshot.brand_tokens,
      content: snapshot.content,
    });
    if (!definition)
      throw new ApiError(
        404,
        'not_found',
        'This website has no pages of its own.',
      );
    return definition;
  },
  bindOfferings: bindHostOfferings,
  render: renderHostPage,
};

/** A published website as real pages, each with its own address. The Launch
 * and SIS services decide what is public and keep what a visitor sends. */
export function createWebsiteHost(
  database: Database,
  options: {
    publicAppOrigin?: string | undefined;
    /** Signs open inquiry forms. Without one, a restart closes them and the
     * visitor is asked to reload; several API instances need to share one. */
    inquirySecret?: string | undefined;
    /** Signs reads of private storage. Without it pages have no pictures and
     * every picture address is not found. */
    signMedia?: SiteMediaSigner | undefined;
    renderer?: Renderer;
  },
) {
  const launch = createLaunchService(
    database,
    options.signMedia,
    options.publicAppOrigin,
  );
  const sis = createSchoolOperationsService(database);
  const inquiry = createHostInquiryBridge(
    {
      resolvePublication: (hostname) => launch.resolveHostPublication(hostname),
      listForms: (hostname) => sis.listPublicWebsiteInquiryForms(hostname),
      submitInquiry: (hostname, command) =>
        sis.submitPublicWebsiteInquiry(hostname, command),
    },
    options.inquirySecret
      ? Buffer.from(options.inquirySecret)
      : randomBytes(32),
  );
  const { signMedia } = options;
  const pages = createHostPageDelivery({
    ...(signMedia
      ? {
          signMedia,
          placements: createHostMediaPlacements((asset) =>
            readHostMedia([asset], asset.assetId, asset.sha256, signMedia),
          ),
        }
      : {}),
    ...(options.renderer ?? pinnedRenderer),
    resolvePublic: (hostname) => launch.resolveHostPublicSource(hostname),
    resolvePreview: (token) => launch.resolveHostPreviewSource(token),
    resolveMedia: (hostname) => launch.resolveHostPublicMedia(hostname),
    inquiry,
  });
  return {
    ...pages,
    submitInquiry: (hostname: string, body: string) =>
      inquiry.submit(hostname, body),
  };
}
