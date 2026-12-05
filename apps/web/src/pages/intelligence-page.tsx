import {
  Button,
  DirectoryTable,
  EmptyState,
  PageFrame,
  PageHeader,
  ReportChart,
  StatCard,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession, type SessionData } from '../lib/session.js';

type View =
  'executive' | 'geography' | 'partnerships' | 'impact' | 'engagement';
type EvidenceRow = {
  id: string;
  label: string;
  state: string;
  detail: string;
  href?: string;
};
type EvidencePage = { items: EvidenceRow[]; nextCursor: string | null };
type LoadEvidence = (
  signal: AbortSignal,
  cursor: string | undefined,
) => Promise<EvidencePage>;

const views: { id: View; title: string; path: string }[] = [
  { id: 'executive', title: 'Executive overview', path: '/intelligence' },
  {
    id: 'geography',
    title: 'Geographic intelligence',
    path: '/intelligence/geography',
  },
  {
    id: 'partnerships',
    title: 'Partnerships and funding',
    path: '/intelligence/partnerships',
  },
  { id: 'impact', title: 'Community impact', path: '/intelligence/impact' },
  { id: 'engagement', title: 'Engagement', path: '/intelligence/engagement' },
];

function access(session: SessionData | undefined) {
  const capabilities = session?.workspace.capabilities ?? [];
  const institutional = Boolean(session?.workspace.organizationId);
  return {
    management: institutional && capabilities.includes('manage_organization'),
    finance: institutional && capabilities.includes('read_finance'),
    programs:
      institutional &&
      (capabilities.includes('write_catalog') ||
        capabilities.includes('write_enrollment')),
    enrollment: institutional && capabilities.includes('write_enrollment'),
  };
}

export function canUseIntelligence(session: SessionData | undefined): boolean {
  const permissions = access(session);
  return permissions.management || permissions.finance || permissions.programs;
}

function allowedView(view: View, permissions: ReturnType<typeof access>) {
  switch (view) {
    case 'executive':
      return (
        permissions.management || permissions.finance || permissions.programs
      );
    case 'geography':
    case 'engagement':
      return permissions.management;
    case 'partnerships':
      return permissions.management || permissions.finance;
    case 'impact':
      return permissions.programs;
  }
}

function EvidencePanel({
  source,
  title,
  description,
  load,
  destination,
}: {
  source: string;
  title: string;
  description: string;
  load: LoadEvidence;
  destination: string;
}) {
  const { scopeKey } = useSession();
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors[cursors.length - 1];
  const [focusedState, setFocusedState] = useState<string | null>(null);
  const query = useSdkQuery(
    `${scopeKey}:intelligence:${source}:${cursor ?? 'first'}`,
    (signal) => load(signal, cursor),
  );
  const page = query.loading || query.error ? undefined : query.data;
  const counts = new Map<string, number>();
  for (const row of page?.items ?? []) {
    const state = row.state || 'Unknown';
    counts.set(state, (counts.get(state) ?? 0) + 1);
  }
  const points = Array.from(counts, ([id, value]) => ({
    id,
    label: id,
    value,
  })).sort((a, b) => a.id.localeCompare(b.id));
  const selectedState = counts.has(focusedState ?? '') ? focusedState : null;
  const rows = (page?.items ?? []).filter(
    (row) => !selectedState || (row.state || 'Unknown') === selectedState,
  );

  return (
    <WorkspacePanel
      title={title}
      description={description}
      actions={
        <Button asChild variant="ghost" size="sm">
          <Link to={destination}>Open source workspace</Link>
        </Button>
      }
    >
      <p>
        Source: {source}. Current authorized records, not a historical or
        certified aggregate.
      </p>
      {page ? (
        <div className="record-stack">
          <div className="dashboard-grid">
            <StatCard
              label="Records on this page"
              value={page.items.length}
              hint={page.nextCursor ? 'More records available' : 'Last page'}
            />
            <StatCard
              label="Lifecycle states on this page"
              value={points.length}
              hint="Not a population-wide measure"
            />
            <StatCard
              label="Records in current focus"
              value={rows.length}
              hint={selectedState ?? 'All states on this page'}
            />
          </div>
          {points.length ? (
            <ReportChart
              spec={{
                kind: 'comparison',
                title: title + ' by state',
                description: 'Counts of records on the current API page only.',
                valueLabel: 'Records on page',
                format: 'count',
                points,
              }}
              interaction={{
                selectedId: selectedState,
                onSelectionChange: setFocusedState,
              }}
              definitions="Each returned record contributes once. No historical, cross-owner, or unique-person aggregate is implied."
            />
          ) : null}
        </div>
      ) : null}
      <DirectoryTable
        label={title}
        caption="Operational evidence for the active workspace. Page counts are not totals."
        rows={rows}
        rowKey={(row) => row.id}
        columns={[
          {
            id: 'record',
            title: 'Record',
            render: (row) =>
              row.href ? <Link to={row.href}>{row.label}</Link> : row.label,
          },
          { id: 'state', title: 'State', render: (row) => row.state },
          { id: 'detail', title: 'Details', render: (row) => row.detail },
        ]}
        loading={query.loading ? 'Reading authorized evidence.' : false}
        {...(query.error
          ? {
              error:
                query.error instanceof Error
                  ? query.error.message
                  : 'Evidence could not be loaded.',
            }
          : {})}
        onRetry={() => void query.refetch()}
        empty={
          <EmptyState
            title="No records returned"
            description="This is not a verified zero for a reporting metric."
          />
        }
      />
      {page ? (
        <div className="action-row">
          <span>
            Page {cursors.length} · {page.items.length} records shown
          </span>
          <Button
            type="button"
            variant="outline"
            disabled={cursors.length === 1}
            onClick={() => {
              setFocusedState(null);
              setCursors((current) => current.slice(0, -1));
            }}
          >
            Previous
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!page.nextCursor || cursors.includes(page.nextCursor)}
            onClick={() => {
              if (page.nextCursor && !cursors.includes(page.nextCursor)) {
                setFocusedState(null);
                setCursors((current) => [
                  ...current,
                  page.nextCursor ?? undefined,
                ]);
              }
            }}
          >
            Next
          </Button>
        </div>
      ) : null}
    </WorkspacePanel>
  );
}

function Unavailable({ children }: { children: string }) {
  return (
    <WorkspaceNotice tone="attention">
      {children} Governed reporting results are unavailable until the canonical
      reporting API and disclosure controls are accepted. No estimate or zero is
      substituted.
    </WorkspaceNotice>
  );
}

export function IntelligencePage({ view }: { view: View }) {
  const { context } = useApiContext();
  const { session, headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const permissions = access(session);
  const organizationId = session?.workspace.organizationId ?? '';
  const organization = `/organizations/${organizationId}`;
  const selected = views.find((item) => item.id === view);
  const executive = view === 'executive';
  const pagination = (cursor: string | undefined) => ({
    limit: 25,
    ...(cursor ? { cursor } : {}),
  });

  if (!allowedView(view, permissions)) {
    return (
      <PageFrame id="main-content" tabIndex={-1}>
        <PageHeader title="Intelligence unavailable" />
        <WorkspaceNotice tone="info">
          Select a workspace with the required institutional capabilities.
        </WorkspaceNotice>
      </PageFrame>
    );
  }

  return (
    <PageFrame id="main-content" width="dashboard" tabIndex={-1}>
      <PageHeader
        eyebrow="Reporting and intelligence"
        title={selected?.title ?? 'Intelligence'}
        subtitle={session?.workspace.organizationName ?? 'Authorized workspace'}
      />
      <nav className="institutional-navigation" aria-label="Intelligence views">
        {views
          .filter((item) => allowedView(item.id, permissions))
          .map((item) => (
            <NavLink key={item.id} to={item.path} end>
              {item.title}
            </NavLink>
          ))}
      </nav>
      <WorkspaceNotice tone="info">
        Operational evidence only. Results use your active organization,
        operation, site and account context through the canonical SDK. Source
        reads are live, paginated and independently authorized; they are not a
        consistent reporting snapshot.
      </WorkspaceNotice>
      {executive ? (
        <Unavailable>
          Executive outcomes, national reach, comparisons and targets:
        </Unavailable>
      ) : view === 'geography' ? (
        <Unavailable>
          Regional coverage, geographic boundaries and cross-site opportunity
          metrics:
        </Unavailable>
      ) : view === 'partnerships' ? (
        <Unavailable>
          Grant commitments, reconciled receipts and cross-owner funding
          outcomes:
        </Unavailable>
      ) : view === 'impact' ? (
        <Unavailable>
          Unique learners, verified learning time, attendance rates and
          completion outcomes:
        </Unavailable>
      ) : (
        <Unavailable>
          Delivery rates, recipient reach and survey outcomes:
        </Unavailable>
      )}
      <div className="record-stack" key={`${scopeKey}:${view}`}>
        {permissions.management && (executive || view === 'geography') ? (
          <>
            <EvidencePanel
              source="listOperations"
              title="Operations"
              description="Current operation inventory, not operations created during a reporting period."
              destination={organization}
              load={async (signal, cursor) => {
                const result = unwrap(
                  await client.GET(
                    '/api/v1/organizations/{organizationId}/operations',
                    {
                      headers,
                      signal,
                      params: {
                        path: { organizationId },
                        query: pagination(cursor),
                      },
                    },
                  ),
                );
                return {
                  nextCursor: result.nextCursor,
                  items: result.items.map((row) => ({
                    id: row.id,
                    label: row.name,
                    state: row.status,
                    detail: row.kind,
                  })),
                };
              }}
            />
            <EvidencePanel
              source="listSites"
              title="Sites"
              description="Site inventory and local timezones; timezone is not a geographic assignment."
              destination={organization}
              load={async (signal, cursor) => {
                const result = unwrap(
                  await client.GET(
                    '/api/v1/organizations/{organizationId}/sites',
                    {
                      headers,
                      signal,
                      params: {
                        path: { organizationId },
                        query: pagination(cursor),
                      },
                    },
                  ),
                );
                return {
                  nextCursor: result.nextCursor,
                  items: result.items.map((row) => ({
                    id: row.id,
                    label: row.name,
                    state: row.status,
                    detail: `${row.kind} · ${row.timezone}`,
                  })),
                };
              }}
            />
          </>
        ) : null}
        {permissions.management && (executive || view === 'partnerships') ? (
          <EvidencePanel
            source="listAffiliations"
            title="Institutional relationships"
            description="Relationship lifecycle records. Membership does not grant reporting access."
            destination={`${organization}/relationships`}
            load={async (signal, cursor) => {
              const result = unwrap(
                await client.GET(
                  '/api/v1/organizations/{organizationId}/affiliations',
                  {
                    headers,
                    signal,
                    params: {
                      path: { organizationId },
                      query: pagination(cursor),
                    },
                  },
                ),
              );
              return {
                nextCursor: result.nextCursor,
                items: result.items.map((row) => ({
                  id: row.id,
                  label: row.typeCode,
                  state: row.state,
                  detail: `${row.sourceKind} → ${row.targetKind} · ${row.validFrom ?? 'Not effective'} to ${row.validTo ?? 'open'}`,
                })),
              };
            }}
          />
        ) : null}
        {permissions.finance && (executive || view === 'partnerships') ? (
          <EvidencePanel
            source="listOrganizationInvoices"
            title="Invoices"
            description="Invoice balances as returned by the billing API, not funding commitments or cash receipts."
            destination={`${organization}/billing`}
            load={async (signal, cursor) => {
              const result = unwrap(
                await client.GET(
                  '/api/v1/organizations/{organizationId}/invoices',
                  {
                    headers,
                    signal,
                    params: {
                      path: { organizationId },
                      query: pagination(cursor),
                    },
                  },
                ),
              );
              return {
                nextCursor: result.nextCursor,
                items: result.items.map((row) => ({
                  id: row.id,
                  label: row.id,
                  state: row.state,
                  detail: `${row.currency} ${row.outstanding} outstanding of ${row.total}`,
                  href: `${organization}/billing/${row.id}`,
                })),
              };
            }}
          />
        ) : null}
        {permissions.programs && (executive || view === 'impact') ? (
          <EvidencePanel
            source="listPrograms"
            title="Programs"
            description="Visible program catalog records, not program participation or outcomes."
            destination="/catalog"
            load={async (signal, cursor) => {
              const result = unwrap(
                await client.GET('/api/v1/programs', {
                  headers,
                  signal,
                  params: { query: pagination(cursor) },
                }),
              );
              return {
                nextCursor: result.nextCursor,
                items: result.items.map((row) => ({
                  id: row.id,
                  label: row.title,
                  state: row.status,
                  detail: 'Catalog record',
                })),
              };
            }}
          />
        ) : null}
        {permissions.programs && (executive || view === 'impact') ? (
          <EvidencePanel
            source="listDeployments"
            title="Program deployments"
            description="Current delivery deployments, not completed classes."
            destination="/deployments"
            load={async (signal, cursor) => {
              const result = unwrap(
                await client.GET('/api/v1/deployments', {
                  headers,
                  signal,
                  params: { query: pagination(cursor) },
                }),
              );
              return {
                nextCursor: result.nextCursor,
                items: result.items.map((row) => ({
                  id: row.id,
                  label: row.name,
                  state: row.state,
                  detail: 'Deployment record',
                  href: `/deployments/${row.id}`,
                })),
              };
            }}
          />
        ) : null}
        {permissions.enrollment && (executive || view === 'impact') ? (
          <EvidencePanel
            source="listEnrollmentPlacements"
            title="Class enrollment placements"
            description="Credit and noncredit placement records, not unique learners or verified completions."
            destination="/enrollments"
            load={async (signal, cursor) => {
              const result = unwrap(
                await client.GET('/api/v1/enrollments', {
                  headers,
                  signal,
                  params: { query: pagination(cursor) },
                }),
              );
              return {
                nextCursor: result.nextCursor,
                items: result.items.map((row) => ({
                  id: row.classEnrollmentId,
                  label: row.classEnrollmentId,
                  state: row.state,
                  detail: row.creditMode,
                  href: `/classes/${row.classId}`,
                })),
              };
            }}
          />
        ) : null}
        {permissions.management && (executive || view === 'engagement') ? (
          <EvidencePanel
            source="listOrganizationCampaigns"
            title="Campaigns"
            description="Campaign lifecycle records, not message delivery or recipient reach."
            destination={`${organization}/campaigns`}
            load={async (signal, cursor) => {
              const result = unwrap(
                await client.GET(
                  '/api/v1/organizations/{organizationId}/campaigns',
                  {
                    headers,
                    signal,
                    params: {
                      path: { organizationId },
                      query: pagination(cursor),
                    },
                  },
                ),
              );
              return {
                nextCursor: result.nextCursor,
                items: result.items.map((row) => ({
                  id: row.id,
                  label: row.title,
                  state: row.state,
                  detail: row.scheduledAt ?? 'Not scheduled',
                  href: `${organization}/campaigns/${row.id}`,
                })),
              };
            }}
          />
        ) : null}
      </div>
    </PageFrame>
  );
}
