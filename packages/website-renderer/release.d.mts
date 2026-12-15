export type ValidatedTemplatePack = {
  id: string;
  contract: Record<string, unknown>;
};

export type TemplateReleasePlan = {
  manifestSha256: string;
  sourceRevision: string;
  packs: ValidatedTemplatePack[];
  installed: boolean;
};

export function validateTemplateRelease(
  directory: string,
  approval: { manifestSha256: string; sourceRevision: string },
): TemplateReleasePlan;
