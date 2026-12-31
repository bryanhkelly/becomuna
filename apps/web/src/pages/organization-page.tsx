import { useAddressName } from '../lib/use-address-name.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { Button, ContentTabs, Notice } from '@becomuna/brentwood';
import {
  OrganizationRecordPage as OrganizationRecordView,
  type OrganizationRecordPageProps,
} from '@becomuna/brentwood/pages';
import { iterateCollection } from '@becomuna/sdk';
import { useMemo, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { MessageTemplates } from '../components/message-templates.js';
import { OrganizationAlerts } from '../components/organization-alerts.js';
import { OrganizationAttention } from '../components/organization-attention.js';
import { OrganizationAnnouncements } from '../components/organization-announcements.js';
import { OrganizationCampaigns } from '../components/organization-campaigns.js';
import { OrganizationClassification } from '../components/organization-classification.js';
import { OrganizationFunding } from '../components/organization-funding.js';
import { OrganizationGoLinks } from '../components/organization-go-links.js';
import { OrganizationGradingDefaults } from '../components/organization-grading-defaults.js';
import { OrganizationInvoices } from '../components/organization-invoices.js';
import { OrganizationPartners } from '../components/organization-partners.js';
import { OrganizationSettings } from '../components/organization-settings.js';
import { OrganizationSurveys } from '../components/organization-surveys.js';
import {
  choiceError,
  formErrors,
  requiredError,
  useAdministrationForm,
} from '../lib/administration-form.js';
import { unwrap } from '../lib/api.js';
import { onlyScopeId } from '../lib/organization-structure.js';
import { useOrganizationStructure } from '../lib/use-organization-structure.js';
import { useSdkQuery } from '../lib/query.js';
import { FavoriteButton } from '../components/favorite-button.js';
import { useRecentDestinationScope } from '../lib/recent-destination-scope.js';
import { useRecordRecentDestination } from '../lib/recent-destinations.js';
import { codeLabel } from '../lib/format.js';
import { historyTab } from '../components/record-history.js';
import { RelatedRecords } from '../components/related-records.js';
import {
  organizationAccess,
  organizationSections,
  organizationViews,
  type OrganizationAccess,
} from '../lib/organization-sections.js';
import { recordPath } from '../lib/record-routes.js';
import { urlChoice, withUrlValue } from '../lib/url-state.js';

type Operation = {
  id: string;
  name: string;
  kind: string;
  status: string;
  entityRefId: string;
};

type Site = {
  id: string;
  name: string;
  kind: string;
  timezone: string;
  status: string;
  entityRefId: string;
};

const operationKinds = [
  { value: 'school', label: 'School' },
  { value: 'community_learning', label: 'Community learning' },
  { value: 'workforce_training', label: 'Workforce training' },
  { value: 'adult_learning', label: 'Adult learning' },
  { value: 'youth_learning', label: 'Youth learning' },
  { value: 'online_learning', label: 'Online learning' },
  { value: 'other', label: 'Other' },
];

const siteKinds = [
  { value: 'physical', label: 'Physical' },
  { value: 'virtual', label: 'Virtual' },
];

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : undefined;

/** A failed collection read, in the shape the related collections take. */
const errorProp = (error: unknown): { error?: string } =>
  error instanceof Error ? { error: error.message } : {};

export function OrganizationPage() {
  const { organizationId = '' } = useParams();
  const { client, scopeKey, session } = useScopedSdk();
  const [params, setParams] = useSearchParams();
  const asked = urlChoice(
    params.get('section'),
    organizationSections,
    'overview',
  );
  const access = organizationAccess(session?.workspace, organizationId);
  const tab = access.sections.includes(asked) ? asked : 'overview';
  // Each section has its own views and filters; none carry to the next.
  const setTab = (next: string) =>
    setParams(
      withUrlValue(new URLSearchParams(), 'section', next, 'overview'),
      { replace: true },
    );
  const headers = useMemo(
    () => ({ 'x-becomuna-organization': organizationId }),
    [organizationId],
  );
  const canManage = access.manage;
  const canEstablish =
    access.manageWide && ['overview', 'operations', 'sites'].includes(tab);
  const record = useSdkQuery(
    `${scopeKey}:organization:${organizationId}`,
    async (signal) => {
      const response = await client.GET(
        '/api/v1/organizations/{organizationId}',
        {
          headers,
          signal,
          params: { path: { organizationId } },
        },
      );
      return unwrap(response);
    },
  );
  const operations = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:operations`,
    async (signal) => {
      return iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/operations',
              {
                headers,
                signal,
                params: {
                  path: { organizationId },
                  query: { limit: 99, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { signal },
      );
    },
  );
  const sites = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:sites`,
    async (signal) => {
      return iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/organizations/{organizationId}/sites', {
              headers,
              signal,
              params: {
                path: { organizationId },
                query: { limit: 99, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { signal },
      );
    },
  );

  useAddressName(organizationId, record.data?.name);
  const shortcut = record.data
    ? { kind: 'organization' as const, id: organizationId }
    : undefined;
  useRecordRecentDestination(useRecentDestinationScope(), shortcut);

  const structure = useOrganizationStructure(organizationId).data;
  const onlyOperation = onlyScopeId('operation', structure);
  const oneOperation =
    structure?.multipleOperations === false && structure.operationCount > 0;
  const operationOptions = (
    (operations.data?.items ?? []) as readonly Operation[]
  ).map((operation) => ({ value: operation.id, label: operation.name }));
  const establishOperation = useAdministrationForm({
    initial: { name: '', kind: '' },
    draftKey: `${organizationId}:establish-operation`,
    validate: (draft) =>
      formErrors({
        name: requiredError(draft.name),
        kind: choiceError(draft.kind, operationKinds, true),
      }),
    submit: async (draft, idempotencyKey) => {
      const response = await client.POST(
        '/api/v1/organizations/{organizationId}/operations',
        {
          headers,
          params: { path: { organizationId } },
          body: { id: idempotencyKey, name: draft.name, kind: draft.kind },
        },
      );
      return unwrap(response);
    },
    refresh: [operations.refetch],
  });
  const createSite = useAdministrationForm({
    initial: {
      operationId: onlyOperation,
      name: '',
      kind: '',
      timezone: 'America/Los_Angeles',
    },
    draftKey: `${organizationId}:create-site:${onlyOperation}`,
    validate: (draft) =>
      formErrors({
        operationId: choiceError(draft.operationId, operationOptions, true),
        name: requiredError(draft.name),
        kind: choiceError(draft.kind, siteKinds, true),
        timezone: requiredError(draft.timezone),
      }),
    submit: async (draft, idempotencyKey) => {
      const response = await client.POST(
        '/api/v1/organizations/{organizationId}/sites',
        {
          headers,
          params: { path: { organizationId } },
          body: {
            id: idempotencyKey,
            operationId: draft.operationId,
            name: draft.name,
            kind: draft.kind,
            timezone: draft.timezone,
          },
        },
      );
      return unwrap(response);
    },
    refresh: [sites.refetch],
  });

  const base = recordPath({
    kind: 'organization',
    organizationId: organizationId,
  });

  const data = record.data;
  const state: OrganizationRecordPageProps['state'] = data
    ? {
        kind: 'ready',
        record: {
          name: data.name,
          subtitle: data.legalName || 'Organization',
          status: { label: codeLabel(data.status), tone: 'neutral' },
          facts: [
            { label: 'Legal name', value: data.legalName || 'Not set' },
            {
              label: 'Reference for partners',
              value: <code>{data.id}</code>,
            },
          ],
          // Shown only when the organization runs more than one.
          ...(oneOperation
            ? {}
            : {
                operations: {
                  rows: (
                    (operations.data?.items ?? []) as readonly Operation[]
                  ).map((item) => ({
                    id: item.id,
                    name: item.name,
                    kind: codeLabel(item.kind),
                    status: { label: codeLabel(item.status), tone: 'neutral' },
                  })),
                  loading: operations.loading ? 'Loading operations.' : false,
                  ...errorProp(operations.error),
                  onRetry: () => void operations.refetch(),
                  description: 'Schools and programs this organization runs.',
                  caption: 'Operations of this organization',
                  ...(operations.data?.complete === false
                    ? { partial: 'More operations exist than are shown here.' }
                    : {}),
                  empty: { title: 'No operations found' },
                },
              }),
          sites: {
            rows: ((sites.data?.items ?? []) as readonly Site[]).map(
              (item) => ({
                id: item.id,
                name: item.name,
                kind: codeLabel(item.kind),
                timezone: item.timezone,
                status: { label: codeLabel(item.status), tone: 'neutral' },
                openAllowed: true,
                href: `${base}/sites/${item.id}/settings`,
              }),
            ),
            loading: sites.loading ? 'Loading sites.' : false,
            ...errorProp(sites.error),
            onRetry: () => void sites.refetch(),
            description:
              'Places where this organization teaches. Open one for its settings.',
            caption: 'Sites of this organization',
            ...(sites.data?.complete === false
              ? { partial: 'More sites exist than are shown here.' }
              : {}),
            empty: { title: 'No sites found' },
          },
        },
      }
    : record.error != null
      ? {
          kind: 'error',
          message: errorMessage(record.error) ?? 'The record could not load.',
        }
      : {
          kind: 'loading',
          message: 'Loading the organization.',
        };

  return (
    <OrganizationRecordView
      frameId="main-content"
      state={state}
      selectedTab={tab}
      onTabChange={setTab}
      onRetry={() => void record.refetch()}
      breadcrumbs={
        <>
          <Link to="/organizations">Organizations</Link>
          <span aria-hidden="true"> / </span>
          <span aria-current="page">{data?.name ?? 'Organization'}</span>
        </>
      }
      actions={
        <>
          {canManage ? (
            <Button asChild variant="default">
              <Link to={`${base}/people#invite-staff`}>Invite staff</Link>
            </Button>
          ) : null}
          <FavoriteButton record={shortcut} />
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              void record.refetch();
              void operations.refetch();
              void sites.refetch();
            }}
          >
            Refresh
          </Button>
        </>
      }
      overviewContent={
        data ? (
          <>
            {asked !== tab ? (
              <Notice tone="attention">
                That part of the organization needs a role you do not have in
                the workspace you selected.
              </Notice>
            ) : null}
            <OrganizationAttention
              organizationId={organizationId}
              access={access}
            />
          </>
        ) : null
      }
      rail={
        access.current ? (
          <RelatedRecords kind="organization" recordId={organizationId} />
        ) : null
      }
      additionalTabs={[
        ...sectionTabs(organizationId, access, tab),
        ...(access.manageWide
          ? [historyTab('organization', organizationId, tab)]
          : []),
      ]}
      {...(canEstablish
        ? {
            commands: {
              // A level answered No in setup is not offered here; the answer
              // changes in Settings.
              ...(oneOperation
                ? {}
                : {
                    establishOperation: {
                      ...establishOperation,
                      kindOptions: operationKinds,
                    },
                  }),
              ...(structure?.multipleSites === false && structure.siteCount > 0
                ? {}
                : {
                    createSite: {
                      ...createSite,
                      operationOptions,
                      kindOptions: siteKinds,
                    },
                  }),
            },
          }
        : {})}
    />
  );
}

/** The grouped sections. Only the open one is mounted, so only it reads. */
function sectionTabs(
  organizationId: string,
  access: OrganizationAccess,
  open: string,
) {
  const props = { organizationId };
  return [
    {
      id: 'partners',
      label: 'People and partners',
      content: <OrganizationPartners {...props} access={access} />,
    },
    {
      id: 'communications',
      label: 'Communications',
      content: (
        <SectionViews
          label="Communications"
          views={organizationViews.communications}
          tabs={{
            announcements: {
              label: 'Announcements',
              content: <OrganizationAnnouncements {...props} />,
            },
            campaigns: {
              label: 'Campaigns',
              content: <OrganizationCampaigns {...props} />,
            },
            surveys: {
              label: 'Surveys',
              content: <OrganizationSurveys {...props} />,
            },
            alerts: {
              label: 'Urgent alerts',
              content: <OrganizationAlerts {...props} />,
            },
            templates: {
              label: 'Message templates',
              content: <MessageTemplates {...props} />,
            },
          }}
        />
      ),
    },
    {
      id: 'finance',
      label: 'Finance',
      content: (
        <SectionViews
          label="Finance"
          views={organizationViews.finance.filter((view) =>
            view === 'invoices' ? access.invoices : access.funding,
          )}
          tabs={{
            invoices: {
              label: 'Invoices',
              content: <OrganizationInvoices {...props} />,
            },
            funding: {
              label: 'Funding',
              content: (
                <OrganizationFunding
                  {...props}
                  decides={access.fundingDecisions}
                />
              ),
            },
          }}
        />
      ),
    },
    {
      id: 'settings',
      label: 'Settings',
      content: (
        <SectionViews
          label="Settings"
          views={organizationViews.settings.filter((view) =>
            view === 'go-links'
              ? access.manage
              : view !== 'grading' || access.manageWide,
          )}
          tabs={{
            general: {
              label: 'General',
              content: (
                <OrganizationSettings
                  {...props}
                  canManage={access.manageWide}
                />
              ),
            },
            classification: {
              label: 'Classification',
              content: (
                <OrganizationClassification
                  {...props}
                  canManage={access.manage}
                />
              ),
            },
            grading: {
              label: 'Grading',
              content: <OrganizationGradingDefaults {...props} />,
            },
            'go-links': {
              label: 'Go Links',
              content: <OrganizationGoLinks {...props} />,
            },
          }}
        />
      ),
    },
  ]
    .filter((item) => access.sections.some((section) => section === item.id))
    .map((item) => (item.id === open ? item : { ...item, content: null }));
}

/** The views of one section, kept in the address. */
function SectionViews<T extends string>({
  label,
  views,
  tabs,
}: {
  label: string;
  views: readonly T[];
  tabs: Record<T, { label: string; content: ReactNode }>;
}) {
  const [params, setParams] = useSearchParams();
  const first = views[0];
  if (!first) return null;
  const open = urlChoice(params.get('view'), views, first);
  const single = views.length === 1;
  return single ? (
    tabs[first].content
  ) : (
    <ContentTabs
      label={label}
      selected={open}
      onChange={(next) =>
        setParams(
          (current) => {
            const search = new URLSearchParams();
            search.set('section', current.get('section') ?? '');
            return withUrlValue(search, 'view', next, first);
          },
          { replace: true },
        )
      }
      tabs={views.map((view) => ({
        id: view,
        label: tabs[view].label,
        content: view === open ? tabs[view].content : null,
      }))}
    />
  );
}
