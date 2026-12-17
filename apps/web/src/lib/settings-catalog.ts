import { isPersonalContext } from './personal-context.js';

/** Existing destinations only. This catalog does not invent configuration. */
export interface SettingsDestination {
  id: string;
  label: string;
  description: string;
  href: string;
}

export interface SettingsGroup {
  id: string;
  title: string;
  description: string;
  destinations: SettingsDestination[];
}

export interface SettingsNavItem {
  id: string;
  label: string;
  href: string;
}

export interface SettingsContext {
  personal: boolean;
  workspace: {
    organizationId: string | null;
    siteId: string | null;
    siteScoped: boolean;
    roles: readonly string[];
    capabilities: readonly string[];
  };
}

export function settingsContextFromSession(session: {
  actor: { personId: string };
  context: { grantKind: string; representedPersonId: string };
  workspace: SettingsContext['workspace'];
}): SettingsContext {
  return {
    personal: isPersonalContext(session),
    workspace: session.workspace,
  };
}

function allows(capabilities: readonly string[], capability: string) {
  return capabilities.includes(capability);
}

export function settingsNavigation(
  context: SettingsContext,
): SettingsNavItem[] {
  const items: SettingsNavItem[] = [];
  if (context.personal) {
    items.push({
      id: 'personal-settings',
      label: 'Personal settings',
      href: '/me/settings',
    });
  }
  const organizationId = context.workspace.organizationId;
  const canManage = allows(
    context.workspace.capabilities,
    'manage_organization',
  );
  if (organizationId && canManage) {
    items.push({
      id: 'organization-settings',
      label: 'Organization settings',
      href: `/organizations/${organizationId}/settings`,
    });
    if (context.workspace.siteId) {
      items.push({
        id: 'site-settings',
        label: 'Site settings',
        href: `/organizations/${organizationId}/sites/${context.workspace.siteId}/settings`,
      });
    }
  }
  return items;
}

export function personalSettingsGroups(
  context: SettingsContext,
): SettingsGroup[] {
  if (!context.personal) return [];
  const groups: SettingsGroup[] = [
    {
      id: 'account-destinations',
      title: 'Account records',
      description:
        'Profile, notification receipts and role invitations for this account.',
      destinations: [
        {
          id: 'profile',
          label: 'Professional profile',
          description: 'Read and publish your professional profile.',
          href: '/me/professional-profile',
        },
        {
          id: 'notifications',
          label: 'Notifications',
          description:
            'Notification receipts for this account. Communication choices are saved on this page.',
          href: '/notifications',
        },
        {
          id: 'role-invitation',
          label: 'Role invitation',
          description: 'Accept a role already issued to your account.',
          href: '/me/role-invitation',
        },
      ],
    },
  ];
  const organizationId = context.workspace.organizationId;
  const destinations: SettingsDestination[] = [];
  if (
    organizationId &&
    allows(context.workspace.capabilities, 'manage_organization')
  ) {
    destinations.push({
      id: 'organization-settings',
      label: 'Organization settings',
      description:
        'Institutional profile, sites and organization configuration.',
      href: `/organizations/${organizationId}/settings`,
    });
    if (context.workspace.siteId) {
      destinations.push({
        id: 'site-settings',
        label: 'Site settings',
        description: 'Settings for the site selected in this workspace.',
        href: `/organizations/${organizationId}/sites/${context.workspace.siteId}/settings`,
      });
    }
  }
  if (destinations.length) {
    groups.push({
      id: 'workspace-settings',
      title: 'Workspace configuration',
      description:
        'Institutional configuration for the selected workspace. Personal choices stay on this page.',
      destinations,
    });
  }
  return groups;
}

export function organizationSettingsGroups(
  context: SettingsContext,
  organizationId: string,
): SettingsGroup[] {
  const groups: SettingsGroup[] = [];
  const capabilities = context.workspace.capabilities;
  const manage = allows(capabilities, 'manage_organization');
  const aligned = context.workspace.organizationId === organizationId;
  const base = `/organizations/${organizationId}`;
  if (aligned) {
    if (manage) {
      groups.push({
        id: 'access',
        title: 'People and access',
        description:
          'Staff, role assignments and invitations for this organization.',
        destinations: [
          {
            id: 'people',
            label: 'Manage staff and permissions',
            description: 'People, role assignments and invitations.',
            href: `${base}/people`,
          },
        ],
      });
      groups.push({
        id: 'communications',
        title: 'Communications',
        description: 'Surveys and campaigns configured for this organization.',
        destinations: [
          {
            id: 'surveys',
            label: 'Surveys',
            description: 'Questionnaires and survey campaigns.',
            href: `${base}/surveys`,
          },
          {
            id: 'campaigns',
            label: 'Campaigns',
            description: 'Communication campaigns.',
            href: `${base}/campaigns`,
          },
        ],
      });
    }
    groups.push({
      id: 'structure',
      title: 'Institution structure',
      description:
        'Networks, affiliations and classification for this organization.',
      destinations: [
        {
          id: 'relationships',
          label: 'Networks and affiliations',
          description: 'Institutional networks and affiliations.',
          href: `${base}/relationships`,
        },
        {
          id: 'classification',
          label: 'Classification',
          description: 'Tags on institutional records.',
          href: `${base}/classification`,
        },
      ],
    });
    const commerce: SettingsDestination[] = [];
    if (allows(capabilities, 'read_finance')) {
      commerce.push({
        id: 'billing',
        label: 'Billing',
        description: 'Invoices and billing records.',
        href: `${base}/billing`,
      });
    }
    if (allows(capabilities, 'write_finance')) {
      commerce.push({
        id: 'purchasing',
        label: 'Purchasing and licensing',
        description: 'Purchases and licenses.',
        href: `${base}/purchasing`,
      });
    }
    if (manage || allows(capabilities, 'write_finance')) {
      commerce.push({
        id: 'funding',
        label: 'Funding',
        description: 'Funding records for this organization.',
        href: `${base}/funding`,
      });
    }
    if (allows(capabilities, 'write_enrollment')) {
      commerce.push({
        id: 'professional-services',
        label: 'Professional services',
        description: 'Professional service requests.',
        href: `${base}/professional-services`,
      });
    }
    if (commerce.length) {
      groups.push({
        id: 'commerce',
        title: 'Commerce',
        description:
          'Billing, purchasing, funding and professional services already available for this organization.',
        destinations: commerce,
      });
    }
    if (
      allows(capabilities, 'write_catalog') ||
      allows(capabilities, 'write_enrollment')
    ) {
      groups.push({
        id: 'programs',
        title: 'Programs and enrollment',
        description:
          'Program administration for the selected operation. These pages are the existing program workspaces.',
        destinations: [
          {
            id: 'catalog',
            label: 'Catalog',
            description: 'Catalog records.',
            href: '/catalog',
          },
          {
            id: 'curriculum',
            label: 'Curriculum',
            description: 'Curriculum authoring.',
            href: '/curriculum',
          },
          {
            id: 'deployments',
            label: 'Deployments',
            description: 'Program deployments.',
            href: '/deployments',
          },
          {
            id: 'classes',
            label: 'Classes',
            description: 'Class directory.',
            href: '/classes',
          },
          {
            id: 'enrollments',
            label: 'Admissions and capacity',
            description: 'Enrollment and capacity.',
            href: '/enrollments',
          },
          {
            id: 'completion',
            label: 'Completion policy',
            description: 'Completion policy.',
            href: '/completion',
          },
        ],
      });
    }
    const records: SettingsDestination[] = [];
    const registrar = capabilities.some(
      (capability) =>
        /^(read|write|issue)_academic_record$/.test(capability) ||
        /^(read|write)_attendance$/.test(capability),
    );
    if (registrar) {
      records.push(
        {
          id: 'registrar',
          label: 'Registrar records',
          description: 'Official academic records for the selected operation.',
          href: '/registrar',
        },
        {
          id: 'attendance',
          label: 'Official attendance',
          description:
            'Attendance recording for the selected operation or site.',
          href: '/attendance',
        },
      );
    }
    if (
      capabilities.some((capability) =>
        /^(read|write)_(custody_status|safeguarding|student_health|student_support)$/.test(
          capability,
        ),
      )
    ) {
      records.push({
        id: 'student-services',
        label: 'Restricted services',
        description: 'Support, health, custody and safeguarding records.',
        href: '/student-services',
      });
    }
    if (records.length) {
      groups.push({
        id: 'records',
        title: 'Records and care',
        description:
          'Registrar, attendance and restricted student services for the selected operation.',
        destinations: records,
      });
    }
    if (manage) {
      groups.push({
        id: 'website',
        title: 'Website',
        description:
          'Website templates. Brand and publication for a site stay on that site.',
        destinations: [
          {
            id: 'website-templates',
            label: 'Website templates',
            description:
              'Versioned website templates. Publication requires an authorized site.',
            href: '/website-templates',
          },
        ],
      });
    }
  }
  if (context.personal) {
    groups.push({
      id: 'personal',
      title: 'Personal preferences',
      description:
        'Your personal preferences do not change institutional policy.',
      destinations: [
        {
          id: 'personal-settings',
          label: 'Personal settings',
          description: 'Account, appearance and communication choices.',
          href: '/me/settings',
        },
      ],
    });
  }
  return groups;
}

export function siteSettingsGroups(input: {
  context: SettingsContext;
  organizationId: string;
  siteId: string;
  operationId: string | undefined;
  canManageSite: boolean;
  canManageOrganization: boolean;
}): SettingsGroup[] {
  if (!input.canManageSite) return [];
  const destinations: SettingsDestination[] = [
    {
      id: 'organization-settings',
      label: 'Institutional settings',
      description:
        'Organization profile, sites and institutional configuration.',
      href: `/organizations/${input.organizationId}/settings`,
    },
  ];
  if (input.operationId) {
    destinations.push({
      id: 'website',
      label: 'Manage website and brand',
      description:
        'Brand identity, website revisions and publication for this site.',
      href: `/organizations/${input.organizationId}/operations/${input.operationId}/sites/${input.siteId}/website`,
    });
  }
  destinations.push({
    id: 'launch',
    label: 'Open Launch Studio',
    description:
      'Launch Studio uses the same site records. It is not required to change them.',
    href: `/organizations/${input.organizationId}/sites/${input.siteId}/launch`,
  });
  if (input.canManageOrganization) {
    destinations.push(
      {
        id: 'people',
        label: 'Manage staff and permissions',
        description: 'Organization staff, role assignments and invitations.',
        href: `/organizations/${input.organizationId}/people`,
      },
      {
        id: 'organization',
        label: 'Manage organization and operations',
        description: 'Organization overview, operations and site creation.',
        href: `/organizations/${input.organizationId}`,
      },
    );
  }
  if (input.context.personal) {
    destinations.push({
      id: 'personal',
      label: 'Personal settings',
      description:
        'Account, appearance and communication choices. These do not change site policy.',
      href: '/me/settings',
    });
  }
  return [
    {
      id: 'related',
      title: 'Related configuration',
      description:
        'Website, launch and account destinations that already apply to this site.',
      destinations,
    },
  ];
}
