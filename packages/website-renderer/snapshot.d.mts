export interface RenderedWebsite {
  version: string;
  title: string;
  definitionDigest: string;
  html: string;
}
export interface WebsiteSnapshot {
  templateContract: Record<string, unknown>;
  brandTokens: Record<string, unknown>;
  content: Record<string, unknown>;
}
export interface WebsiteMediaBinding {
  source: 'brand' | 'website';
  purpose: string;
  assetId: string;
  sha256: string;
  contentType: string;
  size: number;
  url: string;
}
export function isInstalledRendererContract(contract: unknown): boolean;
export function validateInstalledContract(
  contract: Record<string, unknown>,
): void;
export function renderWebsiteSnapshot(
  snapshot: WebsiteSnapshot,
  options?: {
    mediaOrigins?: readonly string[];
    media?: readonly WebsiteMediaBinding[];
  },
): RenderedWebsite | null;
