import type { Database } from './foundation/database.js';
import type { SiteMediaSigner } from './modules/launch/contracts.js';
import { createHostInquiryBridge } from './modules/launch/host-inquiry-bridge.js';
import { createHostPageDelivery } from './modules/launch/host-page-delivery.js';
import { createLaunchService } from './modules/launch/service.js';
import { createSchoolOperationsService } from './modules/sis/school-operations-service.js';

type Renderer = Pick<
  Parameters<typeof createHostPageDelivery>[0],
  'bindSnapshot' | 'bindOfferings' | 'render' | 'placements'
>;

/** Candidate composition root: only the verified renderer and authorized
 * placement provider are injected. Source authorization, operational reads
 * and inquiry persistence use the actual Launch and SIS services.
 *
 * Not registered in the running application. The release coordinator must
 * supply an approved exact renderer binder and configure protected preview
 * transport, trusted origin, media and inquiry route controls first.
 */
export function createWebsiteHostCandidate(
  database: Database,
  options: {
    renderer: Renderer;
    inquirySecret: Buffer;
    publicAppOrigin?: string;
    signMedia?: SiteMediaSigner;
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
    options.inquirySecret,
  );
  const pages = createHostPageDelivery({
    ...options.renderer,
    resolvePublic: (hostname) => launch.resolveHostPublicSource(hostname),
    resolvePreview: (token) => launch.resolveHostPreviewSource(token),
    resolveMedia: (hostname) => launch.resolveHostPublicMedia(hostname),
    inquiry,
    ...(options.signMedia ? { signMedia: options.signMedia } : {}),
  });
  return {
    ...pages,
    submitInquiry: (hostname: string, body: string) =>
      inquiry.submit(hostname, body),
  };
}
