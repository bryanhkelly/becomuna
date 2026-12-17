import type {
  TemplateReleaseApproval,
  TemplateReleasePayloadPack,
  TemplateReleasePlan,
} from './release.mjs';
export function siteReleaseInstallPayload(): TemplateReleaseApproval & {
  packs: TemplateReleasePayloadPack[];
};
export function validateSiteReleasePayload(
  approval: TemplateReleaseApproval,
  packs: ReadonlyArray<TemplateReleasePayloadPack>,
): TemplateReleasePlan;
