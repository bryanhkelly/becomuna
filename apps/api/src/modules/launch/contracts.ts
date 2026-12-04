export interface LaunchScope {
  organizationId: string;
  operationId: string;
  siteId: string;
}

export interface RequirementInput {
  code: string;
  title: string;
  criterion: string;
  idempotencyKey: string;
}

export interface SiteMediaInput {
  uploadId: string;
  purpose: string;
}
