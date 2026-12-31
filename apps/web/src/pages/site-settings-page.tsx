import { Drawer } from '@becomuna/brentwood';
import {
  SiteSettingsPage as SiteSettingsView,
  type SiteLearningSpace,
  type SiteLearningSpaceDraft,
  type SiteLifecycleDraft,
  type SiteProfileDraft,
  type SiteRouteIdentityDraft,
} from '@becomuna/brentwood/pages';
import { becomunaError, iterateCollection, type paths } from '@becomuna/sdk';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { SiteRoomRetirement } from '../components/site-room-retirement.js';
import { SiteDeviceAdministration } from '../components/site-device-administration.js';
import {
  choiceError,
  formErrors,
  requiredError,
  useAdministrationForm,
} from '../lib/administration-form.js';
import { organizationSectionPath } from '../lib/organization-sections.js';
import { unwrap } from '../lib/api.js';
import { queryView } from '../lib/page-state.js';
import { relatedGroups, useRelatedRecords } from '../lib/record-connections.js';
import { useUrlChoice } from '../lib/url-state.js';
import { RecordHistory } from '../components/record-history.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { recordPath } from '../lib/record-routes.js';
import { siteAddressNames } from '../lib/site-address-names.js';
import { useSiteCompliance } from '../lib/site-compliance.js';
import { useSiteSetupDetails } from '../lib/site-setup-details.js';
import { launchSetupProgressPath, setupStatus } from '../lib/launch-setup.js';
import { useSiteLaunchApproval } from '../lib/site-launch-approval.js';
import { organizationPeopleHref } from '../lib/my-people-presentation.js';

type Space =
  paths['/api/v1/organizations/{organizationId}/spaces']['get']['responses'][200]['content']['application/json']['items'][number];

const spaceKinds = [
  { value: 'classroom', label: 'Classroom' },
  { value: 'hall', label: 'Hall' },
  { value: 'lab', label: 'Lab' },
  { value: 'office', label: 'Office' },
  { value: 'outdoor', label: 'Outdoor' },
  { value: 'other', label: 'Other' },
];

/** Rooms are physical; online classes get meeting links when scheduled. */
const spaceKindLabel = (kind: string) =>
  kind === 'virtual'
    ? 'Virtual (legacy)'
    : (spaceKinds.find((item) => item.value === kind)?.label ?? kind);

const sections = [
  'overview',
  'profile',
  'location',
  'rooms',
  'documents',
  'approval',
  'website',
  'routes',
  'people',
  'close',
] as const;
type Section = (typeof sections)[number];

/** Where the full list of a site's related records is. */
const relatedLists: Partial<Record<string, { label: string; href: string }>> = {
  program: { label: 'Open programs', href: '/programs' },
  curriculum: { label: 'Open curriculum', href: '/curriculum' },
  class: { label: 'Open classes', href: '/classes' },
  deployment: { label: 'Open programs', href: '/programs' },
};

const deliveryLabel = {
  in_person: 'In person',
  hybrid: 'Hybrid',
  online: 'Online',
} as const;

function slugError(value: string) {
  const slug = value.trim();
  return slug.length <= 80 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)
    ? undefined
    : 'Use lowercase letters, numbers and single hyphens.';
}

function spaceRow(space: Space): SiteLearningSpace {
  return {
    id: space.id,
    name: space.name,
    kind: spaceKindLabel(space.kind),
    capacity: space.capacity == null ? 'Not specified' : String(space.capacity),
    status: space.status,
  };
}

/** Typed capacity as the old number field read it: empty, or a number. */
function capacityValue(text: string): number | '' {
  return text.trim() === '' ? '' : Number(text);
}

export function SiteSettingsPage() {
  const {
    organizationId = '',
    siteId = '',
    section: sectionParam = 'overview',
  } = useParams();
  const section: Section = sections.includes(sectionParam as Section)
    ? (sectionParam as Section)
    : 'overview';
  const { client, scopeKey, session } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const path = { organizationId, siteId };
  const sitePath = `/organizations/${organizationId}/sites/${siteId}`;
  const site = useSdkQuery(
    `${scopeKey}:site-settings:${organizationId}:${siteId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/sites/{siteId}',
          { headers, signal, params: { path } },
        ),
      ),
  );
  const workspace = session?.workspace;
  const canManageSite =
    workspace?.state === 'resolved' &&
    workspace.organizationId === organizationId &&
    workspace.capabilities.includes('manage_organization') &&
    (!workspace.siteScoped || workspace.siteId === siteId);
  // These existing commands still require organization-level authority.
  // A delegated site leader can use site-scoped Launch Studio and branding.
  const canManageOrganization = canManageSite && !workspace.siteScoped;
  const related = useRelatedRecords('site', canManageSite ? siteId : '');
  const [history, setHistory] = useUrlChoice<'' | 'open'>(
    'history',
    ['', 'open'],
    '',
  );
  const [retiring, setRetiring] = useUrlChoice<'' | 'retire'>(
    'rooms',
    ['', 'retire'],
    '',
  );
  // Device administration runs in the selected operation workspace.
  const canManageDevices =
    workspace?.state === 'resolved' &&
    workspace.organizationId === organizationId &&
    Boolean(workspace.operationId) &&
    workspace.capabilities.includes('manage_devices') &&
    (!workspace.siteId || workspace.siteId === siteId);
  const spaces = useSdkQuery(
    `${scopeKey}:site-spaces:${organizationId}:${siteId}:${canManageSite}`,
    async (signal) => {
      if (!canManageSite)
        return { items: [], complete: true, nextCursor: null };
      const directory = await iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/organizations/{organizationId}/spaces', {
              headers,
              signal,
              params: {
                path: { organizationId },
                query: { limit: 99, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 10, signal },
      );
      return {
        ...directory,
        items: directory.items.filter((space) => space.siteId === siteId),
      };
    },
  );
  // The profile read is shared with the site details form, which Launch
  // Studio's form sections render too.
  const setup = useSiteSetupDetails(organizationId, siteId, canManageSite, [
    site.refetch,
  ]);
  const profile = setup.profile;
  const saved = profile.data;
  const data = site.data;
  // Every Launch Studio item is listed here with where it is changed; its
  // progress comes from the site's launch, when it has one.
  const operationId = data?.operationId ?? '';
  const launch = useSdkQuery(
    `${scopeKey}:site-settings-launch:${organizationId}:${operationId}:${siteId}`,
    async (signal) => {
      if (!canManageSite || !operationId) return null;
      const scope = { organizationId, operationId, siteId };
      const current = unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/current',
          { headers, signal, params: { path: scope } },
        ),
      );
      // Once the launch is finished its answers stay readable from here.
      const launchId = current.launchId ?? current.completedLaunchId;
      if (!launchId)
        return { launchId: null, openLaunchId: null, progress: undefined };
      const progress = unwrap(
        await client.GET(launchSetupProgressPath, {
          headers,
          signal,
          params: { path: { ...scope, launchId } },
        }),
      );
      return { launchId, openLaunchId: current.launchId, progress };
    },
  );
  const closed = data?.status === 'closed';
  // A platform administrator approves the launch; the organization's
  // managers ask for it here and in Launch Studio.
  const approval = useSiteLaunchApproval(organizationId, operationId, siteId, {
    enabled: canManageSite,
    canRequest: canManageOrganization && !closed,
  });
  const [created, setCreated] = useState<SiteLearningSpace>();
  const compliance = useSiteCompliance(
    organizationId,
    siteId,
    canManageSite,
    canManageSite && Boolean(data) && !closed,
  );

  const profileForm = useAdministrationForm({
    initial: { name: saved?.name ?? '', timezone: saved?.timezone ?? '' },
    draftKey: `${sitePath}:${saved?.profileRevision ?? ''}`,
    accepted: 'Site profile saved.',
    validate: (draft) =>
      // The site profile API accepts only name and timezone; the address
      // stays a read-only fact, so the draft never carries one.
      formErrors<Omit<SiteProfileDraft, 'address'>>({
        name: requiredError(draft.name),
        timezone: requiredError(draft.timezone),
      }),
    submit: async (draft, idempotencyKey) => {
      if (!saved) throw new Error('Site profile is not loaded.');
      return unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/sites/{siteId}/profile',
          {
            headers,
            params: { path },
            body: {
              id: idempotencyKey,
              expected: {
                siteId,
                organizationId,
                profileRevision: saved.profileRevision,
                name: saved.name,
                timezone: saved.timezone,
                status: saved.status,
              },
              name: draft.name.trim(),
              timezone: draft.timezone.trim(),
            },
          },
        ),
      );
    },
    refresh: [site.refetch, profile.refetch],
  });

  const addressNames = saved && siteAddressNames(saved);
  const routeIdentityForm = useAdministrationForm({
    initial: {
      organizationSlug: addressNames?.organizationSlug ?? '',
      siteSlug: addressNames?.siteSlug ?? '',
    },
    // The form starts from the loaded profile, as the mounted form did.
    draftKey: `${sitePath}:${saved ? 'loaded' : ''}`,
    validate: (draft) =>
      formErrors<SiteRouteIdentityDraft>({
        organizationSlug: slugError(draft.organizationSlug),
        siteSlug: slugError(draft.siteSlug),
      }),
    submit: async (draft) => {
      const result = await client.POST(
        '/api/v1/organizations/{organizationId}/sites/{siteId}/route-identity',
        {
          headers,
          params: { path },
          body: {
            organizationSlug: draft.organizationSlug.trim(),
            siteSlug: draft.siteSlug.trim(),
          },
        },
      );
      if (becomunaError(result.error)?.code === 'conflict')
        throw new Error(
          'One of these names is already used, or is kept for an old link. Choose a different name.',
        );
      return unwrap(result);
    },
    onAccepted: async (result) => {
      const resolved = unwrap(
        await client.GET(
          '/api/v1/site-route-identities/{organizationSlug}/{siteSlug}',
          {
            headers,
            params: {
              path: {
                organizationSlug: result.organizationSlug,
                siteSlug: result.siteSlug,
              },
            },
          },
        ),
      );
      if (
        resolved.siteId !== siteId ||
        resolved.organizationId !== organizationId
      )
        throw new Error(
          'The saved address did not match. Refresh and try again.',
        );
    },
    refresh: [profile.refetch],
  });

  const lifecycleForm = useAdministrationForm({
    initial: { confirmed: false },
    draftKey: `${sitePath}:${data?.revision ?? ''}`,
    validate: (draft) =>
      formErrors<SiteLifecycleDraft>({
        confirmed:
          draft.confirmed === true ? undefined : 'Confirm before applying.',
      }),
    submit: async (_draft, idempotencyKey) => {
      if (!data) throw new Error('Site is not loaded.');
      return unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/sites/{siteId}/transitions',
          {
            headers,
            params: { path },
            body: {
              id: idempotencyKey,
              expectedRevision: data.revision,
              action: data.status === 'closed' ? 'reopen' : 'close',
            },
          },
        ),
      );
    },
    refresh: [site.refetch, profile.refetch],
  });

  const spaceForm = useAdministrationForm({
    initial: { name: '', kind: '', capacity: '' },
    draftKey: sitePath,
    accepted: 'Space created.',
    validate: (draft) => {
      const capacity = capacityValue(draft.capacity);
      return formErrors<SiteLearningSpaceDraft>({
        name: requiredError(draft.name),
        kind: choiceError(draft.kind, spaceKinds, true),
        capacity:
          capacity === '' ||
          (Number.isInteger(capacity) && capacity >= 0 && capacity <= 100000)
            ? undefined
            : 'Enter a whole number from 0 to 100000.',
      });
    },
    submit: async (draft, idempotencyKey) => {
      const capacity = capacityValue(draft.capacity);
      return unwrap(
        await client.POST('/api/v1/organizations/{organizationId}/spaces', {
          headers,
          params: { path: { organizationId } },
          body: {
            id: idempotencyKey,
            siteId,
            name: draft.name.trim(),
            kind: draft.kind,
            ...(typeof capacity === 'number' ? { capacity } : {}),
          },
        }),
      );
    },
    onAccepted: (space) => {
      if (space.siteId !== siteId)
        throw new Error('Created space site mismatch.');
      setCreated(spaceRow(space));
    },
    refresh: [spaces.refetch],
  });

  const roomsBlocked = !saved
    ? undefined
    : saved.delivery === 'online'
      ? ('online' as const)
      : saved.address
        ? undefined
        : ('address' as const);

  const roomItems = (spaces.data?.items ?? []).map(spaceRow);
  const roomsInUse = roomItems.some((room) => room.status !== 'retired');
  const status = setupStatus(launch.data?.progress);
  const launchOverview =
    launch.data?.launchId && operationId
      ? `/organizations/${organizationId}/operations/${operationId}/sites/${siteId}/launches/${launch.data.launchId}`
      : undefined;
  const setupItems =
    canManageSite && data && !closed
      ? [
          ...(operationId
            ? [
                {
                  id: 'website',
                  title: 'Website and brand',
                  description:
                    "Your site's look, its public pages and when they are published.",
                  ...(status ? { summary: status.website.summary } : {}),
                  action: {
                    label: 'Edit website and brand',
                    href: `/organizations/${organizationId}/operations/${operationId}/sites/${siteId}/website${launch.data?.openLaunchId ? `?launchId=${launch.data.openLaunchId}` : ''}`,
                  },
                },
                {
                  id: 'website-file',
                  title: 'Website file',
                  description:
                    'Bring a complete website prepared as a file, with any number of pages.',
                  action: {
                    label: 'Use a website file',
                    href: `/organizations/${organizationId}/operations/${operationId}/sites/${siteId}/website?source=file`,
                  },
                },
              ]
            : []),
          {
            id: 'team',
            title: 'Your team',
            description:
              'Invite teachers, administrators, families and learners.',
            ...(status ? { summary: status.team.summary } : {}),
            action: {
              label: 'Manage people',
              href: organizationPeopleHref(organizationId),
            },
          },
          {
            id: 'programs',
            title: 'Programs and classes',
            description: 'The programs, courses and classes you offer.',
            ...(status ? { summary: status.programs.summary } : {}),
            action: { label: 'Open programs', href: '/programs' },
          },
          ...(session
            ? relatedGroups('site', related.data?.items ?? [], session)
            : []
          ).flatMap(({ kind, label, links, more }) =>
            links[0]
              ? [
                  {
                    id: `related-${kind}`,
                    title: `${label} here`,
                    description:
                      links.map((link) => link.label).join(', ') +
                      (more ? ` and ${String(more)} more` : ''),
                    action:
                      links.length === 1 || !relatedLists[kind]
                        ? {
                            label: `Open ${links[0].label}`,
                            href: links[0].href,
                          }
                        : relatedLists[kind],
                  },
                ]
              : [],
          ),
          ...(canManageOrganization && roomsInUse
            ? [
                {
                  id: 'retire-rooms',
                  title: 'Rooms you no longer use',
                  description:
                    'Retire a room so it can no longer be booked. A site moves online only once its in-person rooms are retired.',
                  action: {
                    label: 'Retire a room',
                    href: `${sitePath}/settings?rooms=retire`,
                  },
                },
              ]
            : []),
          {
            id: 'history',
            title: 'Site history',
            description:
              'Launch approvals, website, documents and changes: what happened, who did it and when.',
            action: {
              label: 'See the history',
              href: `${sitePath}/settings?history=open`,
            },
          },
          {
            id: 'answers',
            title: 'Launch answers and readiness',
            description:
              'Your answers in each launch section, and what is still needed before the site goes live.',
            action: launchOverview
              ? { label: 'Review launch answers', href: launchOverview }
              : { label: 'Start Launch Studio', href: `${sitePath}/launch` },
          },
        ]
      : undefined;
  // What is still to do comes first.
  const unfinished = (id: string) =>
    (id === 'website' && status?.website.done === false) ||
    (id === 'team' && status?.team.done === false) ||
    (id === 'programs' && status?.programs.done === false);
  setupItems?.sort(
    (a, b) => Number(unfinished(b.id)) - Number(unfinished(a.id)),
  );

  return (
    <>
      <SiteSettingsView
        frameId="main-content"
        section={section}
        sectionHref={(next) =>
          `${sitePath}/settings${next === 'overview' ? '' : `/${next}`}`
        }
        organizationSettingsHref={organizationSectionPath(
          organizationId,
          'settings',
        )}
        site={queryView(site, 'Reading site settings.')}
        onRetrySite={() => void site.refetch()}
        {...(data
          ? {
              details: {
                name: data.name,
                kind: saved
                  ? deliveryLabel[saved.delivery]
                  : data.kind === 'virtual'
                    ? 'Online'
                    : 'In person',
                timezone: data.timezone,
                status: data.status,
              },
            }
          : {})}
        canManageSite={canManageSite}
        canManageOrganization={canManageOrganization}
        profile={queryView(profile, 'Loading site profile.')}
        onRetryProfile={() => void profile.refetch()}
        {...(saved
          ? {
              profileFacts: {
                organization: saved.organizationName,
                organizationRoute: saved.organizationSlug ?? 'Not set',
                siteRoute: saved.siteSlug ?? 'Not set',
              },
              ...(roomsBlocked ? { roomsBlocked } : {}),
              profileLockedStatus: saved.status,
              ...(setup.form ? { setupDetailsForm: setup.form } : {}),
              ...(setup.onlineBlocked
                ? { setupDetailsOnlineBlocked: setup.onlineBlocked }
                : {}),
              ...(['active', 'draft'].includes(saved.status)
                ? { profileForm }
                : {}),
            }
          : {})}
        {...(data?.operationId
          ? {
              websiteHref: `/organizations/${organizationId}/operations/${data.operationId}/sites/${siteId}/website`,
            }
          : {})}
        {...(canManageOrganization && saved && !closed
          ? { routeIdentityForm }
          : {})}
        {...(canManageOrganization
          ? { lifecycle: { closed, form: lifecycleForm } }
          : {})}
        spaces={queryView(spaces, 'Loading spaces.')}
        spaceItems={roomItems}
        spacesIncomplete={spaces.data?.complete === false}
        onRetrySpaces={() => void spaces.refetch()}
        {...(canManageDevices && data?.status === 'active'
          ? {
              deviceAdministration: (
                <SiteDeviceAdministration siteId={siteId} />
              ),
            }
          : {})}
        {...(canManageOrganization && data && !closed
          ? {
              spaceForm: {
                ...spaceForm,
                kinds: spaceKinds,
                ...(spaceForm.command.kind === 'accepted' && created
                  ? { created }
                  : {}),
              },
            }
          : {})}
        {...(compliance ? { compliance } : {})}
        {...(canManageSite && operationId ? { approval } : {})}
        launchStudioHref={`${sitePath}/launch`}
        {...(setupItems ? { setupItems } : {})}
        peopleHref={organizationPeopleHref(organizationId)}
        organizationHref={recordPath({
          kind: 'organization',
          organizationId: organizationId,
        })}
      />
      <Drawer
        open={canManageSite && history === 'open'}
        title="Site history"
        {...(data ? { description: data.name } : {})}
        onClose={() => setHistory('')}
      >
        {canManageSite && history === 'open' ? (
          <RecordHistory kind="site" recordId={siteId} />
        ) : null}
      </Drawer>
      <Drawer
        open={canManageOrganization && !closed && retiring === 'retire'}
        title="Retire a room"
        {...(data ? { description: data.name } : {})}
        onClose={() => setRetiring('')}
      >
        <SiteRoomRetirement
          organizationId={organizationId}
          rooms={roomItems}
          refresh={[spaces.refetch, profile.refetch]}
        />
      </Drawer>
    </>
  );
}
