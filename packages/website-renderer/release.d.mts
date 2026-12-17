export type TemplateReleaseApproval = {
  manifestSha256: string;
  sourceRevision: string;
};
export type TemplateReleasePlanPack = {
  id: string;
  version: string;
  contract: Record<string, unknown>;
};
export type TemplateReleasePlan = {
  manifestSha256: string;
  sourceRevision: string;
  packs: TemplateReleasePlanPack[];
  installed: boolean;
};
export type TemplateReleasePayloadPack = {
  code: string;
  displayName: string;
  contract: Record<string, unknown>;
};
export function validateTemplateRelease(
  directory: string,
  approval: TemplateReleaseApproval,
): TemplateReleasePlan;
export function validateTemplateReleasePayload(
  approval: TemplateReleaseApproval,
  packs: ReadonlyArray<TemplateReleasePayloadPack>,
): TemplateReleasePlan;
