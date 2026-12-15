export interface LaunchScope {
  organizationId: string;
  operationId: string;
  siteId: string;
}

export interface LaunchTarget extends LaunchScope {
  launchId: string;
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

/** Internal storage declaration from an authorized immutable website snapshot. */
export interface SiteMediaObject {
  source: 'brand' | 'website';
  purpose: string;
  assetId: string;
  organizationId: string;
  contentType: string;
  size: number;
  sha256: string;
}

export type SiteMediaSigner = (
  object: SiteMediaObject,
  expiresInSeconds: number,
) => string;
