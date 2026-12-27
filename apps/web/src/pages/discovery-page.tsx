import { useAddressNames } from '../lib/use-address-name.js';
import { learningDestination } from '../lib/learning-destination.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  DirectoryTable,
  EmptyState,
  Inline,
  OpportunityCard,
  ProgramCard,
  SegmentedControl,
  StatusBadge,
} from '@becomuna/brentwood';
import {
  DiscoveryCollection,
  DiscoveryPage as BrentwoodDiscoveryPage,
} from '@becomuna/brentwood/pages';
import type { ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { collectionView } from '../lib/collection-view.js';
import { useCollectionViewMode } from '../lib/collection-view-mode.js';
import { unwrap } from '../lib/api.js';
import { loadDeployments } from '../lib/learner-data.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';
import { useUrlChoice } from '../lib/url-state.js';
import { formatPrice } from '../lib/learner-purchase.js';
import { materialPath, useMaterials } from '../lib/materials.js';
import { tutoringPath, tutoringSize, useTutoring } from '../lib/tutoring.js';
import { MaterialPurchaseDrawer } from '../components/material-purchase.js';
import { TutoringPurchaseDrawer } from '../components/tutoring-purchase.js';

const seasonKinds: Record<string, string> = {
  summer_camp: 'Summer camp',
  after_school_enrichment: 'After-school enrichment',
  youth_enrichment: 'Youth enrichment',
  summer_academic_session: 'Summer academic session',
};

const shows = ['all', 'seasonal', 'tutoring', 'materials'] as const;

/** A lifecycle state as a status badge label, for example "in_progress" as "In progress". */
function stateLabel(state: string) {
  const words = state.replace(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Discover: every program and class, only summer and after-school ones, or
 * tutoring and materials once some are for sale. */
export function DiscoveryPage() {
  const [show, setShow] = useUrlChoice('show', shows, 'all');
  const materials = useMaterials();
  const tutoring = useTutoring();
  const selling = show === 'materials' || Boolean(materials.data?.items.length);
  const filter = (
    <SegmentedControl
      label="Show"
      hideLabel
      options={[
        { value: 'all', label: 'All' },
        { value: 'seasonal', label: 'Summer and after-school' },
        ...(show === 'tutoring' || tutoring.data?.items.length
          ? [{ value: 'tutoring', label: 'Tutoring' }]
          : []),
        ...(selling ? [{ value: 'materials', label: 'Materials' }] : []),
      ]}
      value={show}
      onValueChange={(value) =>
        setShow(shows.find((item) => item === value) ?? 'all')
      }
    />
  );
  if (show === 'materials')
    return <Materials filter={filter} materials={materials} />;
  if (show === 'tutoring')
    return <TutoringForSale filter={filter} tutoring={tutoring} />;
  return show === 'seasonal' ? (
    <SeasonalOpportunities filter={filter} />
  ) : (
    <AllOpportunities filter={filter} />
  );
}

interface ForSaleItem {
  id: string;
  href: string;
  title: string;
  description: string;
  sellerName: string;
  kind: string;
  price: string;
  owned: boolean;
}

/** Things sold on their own, opened one at a time in a drawer. */
function ForSale({
  filter,
  title,
  subtitle,
  noun,
  query,
  items,
  children,
}: {
  filter: ReactNode;
  title: string;
  subtitle: string;
  /** How a count of these reads: one, then several. */
  noun: readonly [string, string];
  query: Parameters<typeof collectionView>[0] & {
    refetch: () => Promise<void>;
  };
  items: readonly ForSaleItem[];
  children: ReactNode;
}) {
  const [view, setView] = useCollectionViewMode('discover');
  const [one, several] = noun;
  return (
    <BrentwoodDiscoveryPage
      frameId="main-content"
      title={title}
      subtitle={subtitle}
      actions={filter}
      state={collectionView(
        query,
        items.length,
        `Loading ${several}.`,
        `More ${several} may exist than are shown here.`,
      )}
      onRetry={() => void query.refetch().catch(() => undefined)}
      empty={
        <EmptyState
          title={`No ${several} for sale`}
          description="They appear here once your school sells them."
        />
      }
    >
      <DiscoveryCollection
        title={title}
        view={{
          value: view,
          onValueChange: setView,
          list: (
            <DirectoryTable
              label={title}
              caption={`${items.length} ${items.length === 1 ? one : several}`}
              rows={items}
              rowKey={(row) => row.id}
              rowLabel={(row) => row.title}
              columns={[
                {
                  id: 'title',
                  title: 'Name',
                  render: (row) => <Link to={row.href}>{row.title}</Link>,
                },
                { id: 'kind', title: 'What it is', render: (row) => row.kind },
                {
                  id: 'seller',
                  title: 'Sold by',
                  render: (row) => row.sellerName,
                },
                {
                  id: 'price',
                  title: 'Price',
                  align: 'end',
                  render: (row) => (row.owned ? 'You have this' : row.price),
                },
              ]}
            />
          ),
        }}
      >
        {items.map((item) => (
          <ProgramCard
            key={item.id}
            title={item.title}
            description={item.description}
            href={item.href}
            price={item.price}
            kind={item.kind}
            provider={{ name: item.sellerName }}
            status={{
              label: item.owned ? 'You have this' : 'On sale',
              tone: item.owned ? 'neutral' : 'success',
            }}
            actionLabel={`View ${one}`}
          />
        ))}
      </DiscoveryCollection>
      {children}
    </BrentwoodDiscoveryPage>
  );
}

/** The item a drawer shows, held in the address so it can be linked to. */
function useOpenItem(name: string) {
  const [search, setSearch] = useSearchParams();
  return [
    search.get(name),
    () =>
      setSearch(
        (current) => {
          const next = new URLSearchParams(current);
          next.delete(name);
          return next;
        },
        { replace: true },
      ),
  ] as const;
}

function Materials({
  filter,
  materials,
}: {
  filter: ReactNode;
  materials: ReturnType<typeof useMaterials>;
}) {
  const [open, close] = useOpenItem('material');
  const items = materials.data?.items ?? [];
  return (
    <ForSale
      filter={filter}
      title="Materials"
      subtitle="Practice packs, guides and other files to download."
      noun={['material', 'materials']}
      query={materials}
      items={items.map((item) => ({
        ...item,
        id: item.materialId,
        href: materialPath(item.materialId),
        kind: 'Download',
        price: formatPrice(item.amount, item.currency),
      }))}
    >
      <MaterialPurchaseDrawer
        material={items.find((item) => item.materialId === open)}
        refresh={materials.refetch}
        onClose={close}
      />
    </ForSale>
  );
}

function TutoringForSale({
  filter,
  tutoring,
}: {
  filter: ReactNode;
  tutoring: ReturnType<typeof useTutoring>;
}) {
  const [open, close] = useOpenItem('tutoring');
  const items = tutoring.data?.items ?? [];
  return (
    <ForSale
      filter={filter}
      title="Tutoring"
      subtitle="Sessions with a verified tutor your school assigns."
      noun={['tutoring package', 'tutoring packages']}
      query={tutoring}
      items={items.map((item) => ({
        ...item,
        id: item.packageId,
        href: tutoringPath(item.packageId),
        kind: tutoringSize(item),
        price: formatPrice(item.amount, item.currency),
        owned: false,
      }))}
    >
      <TutoringPurchaseDrawer
        tutoring={items.find((item) => item.packageId === open)}
        refresh={tutoring.refetch}
        onClose={close}
      />
    </ForSale>
  );
}

function SeasonalOpportunities({ filter }: { filter: ReactNode }) {
  const { client, headers, scopeKey, operationId } = useScopedSdk();
  const seasons = useSdkQuery(
    `${scopeKey}:enrichment:${operationId ?? 'all'}`,
    async (signal) => {
      const page = unwrap(
        await client.GET('/api/v1/enrichment-seasons', {
          headers,
          signal,
          params: { query: operationId ? { operationId } : {} },
        }),
      );
      return { items: page.items, complete: !page.nextCursor };
    },
  );
  const [view, setView] = useCollectionViewMode('discover');
  const items = seasons.data?.items ?? [];
  const kind = (code: string) => seasonKinds[code] ?? code;
  return (
    <BrentwoodDiscoveryPage
      frameId="main-content"
      title="Programs and Classes"
      subtitle="Summer and after-school classes. A listing does not equal eligibility or enrollment."
      actions={filter}
      state={collectionView(
        seasons,
        items.length,
        'Loading summer and after-school classes.',
        'More summer and after-school classes may exist.',
      )}
      onRetry={() => void seasons.refetch().catch(() => undefined)}
      empty={
        <EmptyState
          title="No summer or after-school classes"
          description="They appear here once your school offers them."
        />
      }
    >
      <DiscoveryCollection
        title="Summer and after-school"
        view={{
          value: view,
          onValueChange: setView,
          list: (
            <DirectoryTable
              label="Summer and after-school classes"
              caption={
                items.length === 1 ? '1 class' : `${items.length} classes`
              }
              rows={items}
              rowKey={(row) => row.classId}
              rowLabel={(row) => row.classTitle}
              columns={[
                {
                  id: 'class',
                  title: 'Class',
                  render: (row) =>
                    row.registrationOpen ? (
                      <Link to={row.registrationHref}>{row.classTitle}</Link>
                    ) : (
                      row.classTitle
                    ),
                },
                { id: 'program', title: 'Program', render: (row) => row.title },
                {
                  id: 'kind',
                  title: 'Type',
                  render: (row) => kind(row.blueprintCode),
                },
                {
                  id: 'registration',
                  title: 'Registration',
                  render: (row) => (
                    <StatusBadge
                      tone={row.registrationOpen ? 'success' : 'neutral'}
                    >
                      {row.registrationOpen ? 'Open' : 'Closed'}
                    </StatusBadge>
                  ),
                },
              ]}
            />
          ),
        }}
      >
        {items.map((item) => (
          <OpportunityCard
            key={item.classId}
            title={item.classTitle}
            description={`${kind(item.blueprintCode)}, ${item.title}, ${item.deploymentName}`}
            status={{
              label: item.registrationOpen
                ? 'Registration open'
                : 'Registration closed',
              tone: item.registrationOpen ? 'success' : 'neutral',
            }}
            {...(item.registrationOpen
              ? { href: item.registrationHref, actionLabel: 'Register' }
              : {})}
          />
        ))}
      </DiscoveryCollection>
    </BrentwoodDiscoveryPage>
  );
}

function AllOpportunities({ filter }: { filter: ReactNode }) {
  const { client, context, headers, scopeKey } = useScopedSdk();
  const discovery = useSdkQuery(
    `${scopeKey}:learner-discovery`,
    async (signal) => {
      const [programs, deployments] = await Promise.all([
        client.GET('/api/v1/programs', {
          headers,
          signal,
          params: { query: { limit: 99 } },
        }),
        loadDeployments({ api: context, client }, signal),
      ]);
      const page = unwrap(programs);
      return {
        // A program learners may discover is active; draft and retired ones
        // are not offered. Programs have no `published` status.
        programs: page.items.filter((item) => item.status === 'active'),
        deployments,
        complete: !page.nextCursor && deployments.complete,
      };
    },
  );

  const [view, setView] = useCollectionViewMode('discover');
  const navigate = useNavigate();
  const programs = discovery.data?.programs ?? [];
  const deployments = discovery.data?.deployments.items ?? [];
  useAddressNames(discovery.data?.deployments.items);
  useAddressNames(discovery.data?.programs);
  const deploymentPath = (deploymentId: string) =>
    learningDestination(
      recordPath({ kind: 'offering', deploymentId }),
      context,
    );

  const itemCount =
    (discovery.data?.programs.length ?? 0) +
    (discovery.data?.deployments.items.length ?? 0);

  return (
    <BrentwoodDiscoveryPage
      frameId="main-content"
      title="Programs and Classes"
      subtitle="Programs and classes you can explore. Some have requirements to join."
      actions={
        <Inline>
          {filter}
          <Button
            type="button"
            variant="secondary"
            onClick={() => void discovery.refetch()}
          >
            Refresh
          </Button>
        </Inline>
      }
      state={collectionView(
        discovery,
        itemCount,
        'Loading learning opportunities.',
        'More programs may exist than are shown here.',
      )}
      onRetry={() => void discovery.refetch().catch(() => undefined)}
      empty={
        <EmptyState
          title="No learning opportunities in scope"
          description="Published programs and deployed Classes appear only where the active account has discovery access."
        />
      }
    >
      <DiscoveryCollection
        title="Deployed Classes"
        view={{
          value: view,
          onValueChange: setView,
          list: (
            <DirectoryTable
              label="Deployed Classes"
              caption={
                deployments.length === 1
                  ? '1 site program'
                  : `${deployments.length} site programs`
              }
              rows={deployments}
              rowKey={(row) => row.id}
              rowLabel={(row) => row.name}
              columns={[
                {
                  id: 'name',
                  title: 'Opportunity',
                  render: (row) => (
                    <Link to={deploymentPath(row.id)}>{row.name}</Link>
                  ),
                },
                {
                  id: 'state',
                  title: 'Status',
                  render: (row) => (
                    <StatusBadge tone="info">
                      {stateLabel(row.state)}
                    </StatusBadge>
                  ),
                },
              ]}
              rowActionsPresentation="menu"
              rowActions={[
                {
                  id: 'open',
                  label: 'View Classes',
                  allowed: () => true,
                  onClick: (row) => void navigate(deploymentPath(row.id)),
                },
              ]}
            />
          ),
        }}
      >
        {deployments.map((deployment) => (
          <OpportunityCard
            key={deployment.id}
            title={deployment.name}
            href={deploymentPath(deployment.id)}
            status={{ label: stateLabel(deployment.state), tone: 'info' }}
            actionLabel="View Classes"
          />
        ))}
      </DiscoveryCollection>
      <DiscoveryCollection
        title="Published programs"
        view={{
          value: view,
          onValueChange: setView,
          list: (
            <DirectoryTable
              label="Published programs"
              caption={
                programs.length === 1
                  ? '1 program'
                  : `${programs.length} programs`
              }
              rows={programs}
              rowKey={(row) => row.id}
              rowLabel={(row) => row.title}
              columns={[
                { id: 'title', title: 'Program', render: (row) => row.title },
                {
                  id: 'status',
                  title: 'Status',
                  render: (row) => (
                    <StatusBadge tone="success">
                      {stateLabel(row.status)}
                    </StatusBadge>
                  ),
                },
              ]}
            />
          ),
        }}
      >
        {programs.map((program) => (
          <ProgramCard
            key={program.id}
            title={program.title}
            status={{ label: stateLabel(program.status), tone: 'success' }}
          />
        ))}
      </DiscoveryCollection>
    </BrentwoodDiscoveryPage>
  );
}
