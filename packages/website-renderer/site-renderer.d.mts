import type { RenderedWebsite } from './snapshot.mjs';

export const installedSiteKind: 'becomuna-website-pack/v2';
export const siteRendererVersion: string;
export const bundleManifestPath: string;
export const bundleManifestSha256: string;
export const bundleSourceRevision: string;
export const bundleReleaseId: string;
export const bundleRoot: string;
export const unboundOperationalComponents: readonly string[];
export interface SiteRendererIdentity {
  version: string;
  bundleManifestSha256: string;
  adapterSha256: string;
  verifierSha256: string;
  identitySha256: string;
}
export interface SiteSnapshot {
  templateContract: Record<string, unknown>;
  brandTokens: Record<string, unknown>;
  content: Record<string, unknown>;
}
export function siteRendererIdentity(): SiteRendererIdentity;
export function isInstalledSiteContract(contract: unknown): boolean;
export function validateInstalledSiteContract(contract: unknown): void;
export function validateSitePack(pack: unknown): void;
export function validateSiteBrand(brand: unknown): void;
export function validateSiteWebsite(website: unknown): void;
export function listReleasePacks(): string[];
export function buildInstalledSiteContract(
  packId: string,
): Record<string, unknown> & { kind: 'becomuna-website-pack/v2' };
export function renderSiteSnapshot(
  snapshot: SiteSnapshot,
): RenderedWebsite | null;
