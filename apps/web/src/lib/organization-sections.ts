/** The organization record's grouped sections and the views inside them. */
export const organizationSections = [
  'overview',
  'operations',
  'sites',
  'partners',
  'communications',
  'finance',
  'settings',
  'history',
] as const;
export type OrganizationSection = (typeof organizationSections)[number];

export const organizationViews = {
  communications: [
    'announcements',
    'campaigns',
    'surveys',
    'alerts',
    'templates',
  ],
  finance: ['invoices', 'funding'],
  settings: ['general', 'classification', 'grading', 'go-links'],
} as const;
export type OrganizationView =
  (typeof organizationViews)[keyof typeof organizationViews][number];

/** The address of a section, or of one view in it, on the record. */
export function organizationSectionPath(
  organizationId: string,
  section: OrganizationSection,
  view?: OrganizationView,
): string {
  const search = new URLSearchParams({ section });
  if (view) search.set('view', view);
  return `/organizations/${encodeURIComponent(organizationId)}?${search}`;
}

export type OrganizationAccess = {
  /** The record belongs to the selected workspace's organization. */
  current: boolean;
  manage: boolean;
  /** Saving organization settings needs an organization-wide role. */
  manageWide: boolean;
  invoices: boolean;
  fundingDecisions: boolean;
  funding: boolean;
  services: boolean;
  sections: readonly OrganizationSection[];
};

/** Which sections open for the person. The API still decides every read. */
export function organizationAccess(
  workspace:
    | {
        organizationId?: string | null | undefined;
        siteScoped?: boolean | null | undefined;
        capabilities: readonly string[];
      }
    | undefined,
  organizationId: string,
): OrganizationAccess {
  const current = workspace?.organizationId === organizationId;
  const can = (capability: string) =>
    current && Boolean(workspace?.capabilities.includes(capability));
  const manage = can('manage_organization');
  const manageWide = manage && !workspace?.siteScoped;
  const invoices = can('read_finance');
  const fundingDecisions = can('write_finance');
  const funding = manage || fundingDecisions;
  return {
    current,
    manage,
    manageWide,
    invoices,
    fundingDecisions,
    funding,
    services: can('write_enrollment'),
    sections: organizationSections.filter((section) =>
      section === 'communications'
        ? manage
        : section === 'finance'
          ? invoices || funding
          : section !== 'history' || manageWide,
    ),
  };
}

/** The partner choices a proposal offers. Joining a network and partnering
 * with an organization are the only two relationships the database accepts. */
export const partnerKinds = [
  {
    value: 'affiliated_with',
    label: 'Partner with an organization',
    targetKind: 'organization',
  },
  { value: 'member_of', label: 'Join a network', targetKind: 'network' },
] as const;

type Affiliation = {
  id: string;
  typeCode: string;
  state: string;
  sourceKind: string;
  sourceId: string | null;
  targetKind: string;
  targetId: string | null;
};

/** What a relationship is to this organization, and what it may do with it. */
export function partnerStage(
  item: Affiliation,
  organizationId: string,
): {
  label: string;
  tone: 'success' | 'attention' | 'info' | 'neutral';
  canAccept: boolean;
  canEnd: boolean;
} {
  const outgoing = item.sourceId === organizationId;
  if (item.state === 'proposed')
    return outgoing
      ? {
          label: 'Awaiting the partner',
          tone: 'info',
          canAccept: false,
          canEnd: true,
        }
      : {
          label: 'Awaiting your acceptance',
          tone: 'attention',
          canAccept: true,
          canEnd: true,
        };
  if (item.state === 'accepted')
    return {
      label: 'Accepted',
      tone: 'success',
      canAccept: false,
      canEnd: true,
    };
  return {
    label: item.state === 'revoked' ? 'Ended' : item.state,
    tone: 'neutral',
    canAccept: false,
    canEnd: false,
  };
}

/** The organization or network on the other side of a relationship. */
export function partnerOf(item: Affiliation, organizationId: string) {
  return item.sourceId === organizationId
    ? { kind: item.targetKind, id: item.targetId }
    : { kind: item.sourceKind, id: item.sourceId };
}

/** Relationships that wait for this organization's decision. */
export function waitingPartners<T extends Affiliation>(
  items: readonly T[],
  organizationId: string,
): T[] {
  return items.filter((item) => partnerStage(item, organizationId).canAccept);
}

const referencePattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A reference another organization gave the person, or none. */
export function referenceError(value: unknown): string | undefined {
  const text = typeof value === 'string' ? value.trim() : '';
  return !text || referencePattern.test(text)
    ? undefined
    : 'Enter the complete reference.';
}
