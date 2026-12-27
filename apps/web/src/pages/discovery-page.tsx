import { useAddressNames } from '../lib/use-address-name.js';
import { learningDestination } from '../lib/learning-destination.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  DirectoryTable,
  EmptyState,
  OpportunityCard,
  ProgramCard,
  StatusBadge,
} from '@becomuna/brentwood';
import {
  DiscoveryCollection,
  DiscoveryPage as BrentwoodDiscoveryPage,
} from '@becomuna/brentwood/pages';
import { Link, useNavigate } from 'react-router-dom';
import { collectionView } from '../lib/collection-view.js';
import { useCollectionViewMode } from '../lib/collection-view-mode.js';
import { unwrap } from '../lib/api.js';
import { loadDeployments } from '../lib/learner-data.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';

/** A lifecycle state as a status badge label, for example "in_progress" as "In progress". */
function stateLabel(state: string) {
  const words = state.replace(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function DiscoveryPage() {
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
      subtitle="Authorized published programs and deployed Class opportunities. A listing does not equal eligibility or enrollment."
      actions={
        <Button
          type="button"
          variant="secondary"
          onClick={() => void discovery.refetch()}
        >
          Refresh
        </Button>
      }
      state={collectionView(
        discovery,
        itemCount,
        'Loading authorized learning opportunities.',
        'More programs or deployments may exist beyond this bounded discovery read.',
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
                  ? '1 deployment'
                  : `${deployments.length} deployments`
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
