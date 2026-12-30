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
export const offeringsBinding: 'open-registration';
export interface SiteOfferingsInput {
  /** Current listPublicWebsiteOfferings response body for this website. */
  response: { items: readonly unknown[] };
  /** Configured bare HTTPS Becomuna application origin. */
  appOrigin: string;
  /** IANA time zone for displayed dates; default UTC. */
  timeZone?: string;
}
export interface EmbeddedOfferings {
  pageIds: string[];
  count: number;
}
export function renderSiteSnapshot(
  snapshot: SiteSnapshot,
  options?: { offerings?: SiteOfferingsInput },
): (RenderedWebsite & { offerings?: EmbeddedOfferings }) | null;
export interface HostDefinition {
  pack: Record<string, unknown>;
  brand: Record<string, unknown>;
  website: Record<string, unknown> & {
    id: string;
    pages: {
      id: string;
      intent: string;
      title: string;
      items?: string[];
      offerings?: string;
      inquiryFormId?: string;
      footerNavigation?: boolean;
    }[];
    items?: { id: string; kind: string; title: string; summary?: string }[];
  };
}
export function bindHostSnapshot(snapshot: SiteSnapshot): HostDefinition | null;
export function bindHostOfferings(
  offerings: SiteOfferingsInput,
): { id: string; kind: string; title: string; summary?: string }[];
export function renderHostPage(input: object): { html: string };
