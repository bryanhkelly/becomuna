export interface ShcuIdentities {
  readonly namespace: string;
  readonly platformOrganizationId: string;
  readonly ownerPersonId: string;
  readonly ownerAssignmentId: string;
  readonly organization: {
    readonly id: string;
    readonly name: string;
    readonly legalName: string;
  };
  readonly timezone: 'America/Los_Angeles';
  readonly operation: {
    readonly id: string;
    readonly name: string;
    readonly kind: string;
  };
  readonly site: {
    readonly id: string;
    readonly name: string;
    readonly kind: string;
  };
  readonly organizationSlug: string;
  readonly siteSlug: string;
  readonly websiteName: string;
  readonly templateCode: string;
  readonly templateVersionId: string;
  readonly keys: { readonly brand: string; readonly website: string };
}

export interface ShcuSetupDocument {
  content: {
    identity: string;
    about: string;
    programs: string[];
    audiences: string[];
    contact: string;
    actions: string[];
  };
  brand: { name: string; tokens: Record<string, unknown> };
}

export interface ShcuSetupResult {
  dryRun?: true;
  organizationId: string;
  operationId: string;
  siteId: string;
  organizationSlug: string;
  siteSlug: string;
  templateVersionId: string;
  revisionIdempotencyKey: string;
  brandId?: string;
  brandVersionId?: string;
  websiteId?: string;
  revisionId?: string;
  revision?: number;
  publicationId?: string;
  status?: 'awaiting_approval' | 'published';
  siteRoutePath?: string;
  websiteWorkspacePath?: string;
  publicWebsitePath?: string;
}

export const SHCU: ShcuIdentities;
export const contentPath: string;
export function uuidV5(name: string, namespace?: string): string;
export function loadSetupDocument(path?: string): ShcuSetupDocument;
export class SetupError extends Error {
  readonly step: string;
  readonly status: number;
  readonly body: unknown;
}
export function runShcuSetup(options: {
  /** A generated SDK client bound to the owner session; unused in dry-run. */
  client: unknown;
  dryRun: boolean;
  organizationEmail: string | undefined;
  log?: (line: string) => void;
  ids?: ShcuIdentities;
  document?: ShcuSetupDocument;
}): Promise<ShcuSetupResult>;
export function approveShcuRevision(options: {
  /** A generated SDK client bound to an SHCU administrator's session. */
  client: unknown;
  /** Without these, the revision with exactly the document's content. */
  websiteId?: string | undefined;
  revisionId?: string | undefined;
  /** A document of the review, when there is one. */
  evidenceVersionId?: string | undefined;
  log?: (line: string) => void;
  ids?: ShcuIdentities;
  document?: ShcuSetupDocument;
}): Promise<{ revisionId: string; state: string; reviewId: string }>;
