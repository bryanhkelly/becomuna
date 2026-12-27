import { useAddressName } from '../lib/use-address-name.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { Button, Panel, Stack } from '@becomuna/brentwood';
import {
  OrganizationRecordPage as OrganizationRecordView,
  type OrganizationRecordPageProps,
} from '@becomuna/brentwood/pages';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  choiceError,
  formErrors,
  requiredError,
  useAdministrationForm,
} from '../lib/administration-form.js';
import { RecordLinks } from '../components/person-record-links.js';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useRecentDestinationScope } from '../lib/recent-destination-scope.js';
import { useRecordRecentDestination } from '../lib/recent-destinations.js';
import { recordPath } from '../lib/record-routes.js';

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
  const [tab, setTab] = useState('overview');
  const headers = useMemo(
    () => ({ 'x-becomuna-organization': organizationId }),
    [organizationId],
  );
  const canManage =
    session?.workspace.capabilities.includes('manage_organization') ?? false;
  const canEstablish =
    canManage &&
    session?.workspace.organizationId === organizationId &&
    !session.workspace.siteScoped;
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
      const response = await client.GET(
        '/api/v1/organizations/{organizationId}/operations',
        {
          headers,
          signal,
          params: { path: { organizationId }, query: { limit: 25 } },
        },
      );
      return unwrap(response);
    },
  );
  const sites = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:sites`,
    async (signal) => {
      const response = await client.GET(
        '/api/v1/organizations/{organizationId}/sites',
        {
          headers,
          signal,
          params: { path: { organizationId }, query: { limit: 25 } },
        },
      );
      return unwrap(response);
    },
  );

  useAddressName(organizationId, record.data?.name);
  useRecordRecentDestination(
    useRecentDestinationScope(),
    record.data
      ? {
          path: recordPath({
            kind: 'organization',
            organizationId: organizationId,
          }),
          label: record.data.name,
          kind: 'organization',
        }
      : null,
  );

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
      operationId: '',
      name: '',
      kind: '',
      timezone: 'America/Los_Angeles',
    },
    draftKey: `${organizationId}:create-site`,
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

  const capabilities = session?.workspace.capabilities ?? [];
  const base = recordPath({
    kind: 'organization',
    organizationId: organizationId,
  });
  const financeReader = capabilities.includes('read_finance');
  const financeWriter = capabilities.includes('write_finance');
  const link = (label: string, path: string, shown = true) =>
    shown ? [{ label, href: `${base}${path}` }] : [];
  const sections = [
    {
      title: 'People and partners',
      links: [
        ...link('People and access', '/people'),
        ...link('Networks and affiliations', '/relationships'),
        ...link(
          'Professional services',
          '/professional-services',
          capabilities.includes('write_enrollment'),
        ),
      ],
    },
    {
      title: 'Communications',
      links: [
        ...link('Urgent alerts', '/alerts', canManage),
        ...link('Campaigns', '/campaigns', canManage),
        ...link('Surveys', '/surveys', canManage),
      ],
    },
    {
      title: 'Finance',
      links: [
        ...link('Billing', '/billing', financeReader),
        ...link('Purchasing and licensing', '/purchasing', financeWriter),
        ...link('Funding', '/funding', canManage || financeWriter),
      ],
    },
    {
      title: 'Settings',
      links: [
        ...link('Organization settings', '/settings'),
        ...link('Classification', '/classification'),
      ],
    },
  ].filter((section) => section.links.length);

  const data = record.data;
  const state: OrganizationRecordPageProps['state'] = data
    ? {
        kind: 'ready',
        record: {
          name: data.name,
          subtitle: data.legalName || 'Organization',
          status: { label: data.status, tone: 'neutral' },
          facts: [
            { label: 'Organization ID', value: <code>{data.id}</code> },
            {
              label: 'Entity reference',
              value: <code>{data.entityRefId}</code>,
            },
            { label: 'Status', value: data.status },
            { label: 'Legal name', value: data.legalName || 'Not set' },
          ],
          operations: {
            rows: ((operations.data?.items ?? []) as readonly Operation[]).map(
              (item) => ({
                id: item.id,
                name: item.name,
                kind: item.kind,
                reference: item.id,
                status: { label: item.status, tone: 'neutral' },
              }),
            ),
            loading: operations.loading ? 'Loading operations.' : false,
            ...errorProp(operations.error),
            onRetry: () => void operations.refetch(),
            description:
              'Institutional, school, community, and partner activity under this organization.',
            caption: 'Operations in this organization.',
            empty: { title: 'No operations found' },
          },
          sites: {
            rows: ((sites.data?.items ?? []) as readonly Site[]).map(
              (item) => ({
                id: item.id,
                name: item.name,
                kind: item.kind,
                timezone: item.timezone,
                status: { label: item.status, tone: 'neutral' },
                openAllowed: true,
                href: `${base}/sites/${item.id}/settings`,
              }),
            ),
            loading: sites.loading ? 'Loading sites.' : false,
            ...errorProp(sites.error),
            onRetry: () => void sites.refetch(),
            description: 'The places this organization teaches.',
            caption: 'Each site, where it is and its status.',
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
          message: 'Loading organization.',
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
      rail={
        <Stack>
          {sections.map((section) => (
            <Panel key={section.title} title={section.title}>
              <RecordLinks label={section.title} links={section.links} />
            </Panel>
          ))}
        </Stack>
      }
      {...(canEstablish
        ? {
            commands: {
              establishOperation: {
                ...establishOperation,
                kindOptions: operationKinds,
              },
              createSite: {
                ...createSite,
                operationOptions,
                kindOptions: siteKinds,
              },
            },
          }
        : {})}
    />
  );
}
