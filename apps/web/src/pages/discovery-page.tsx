import { learningDestination } from '../lib/learning-destination.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  DiscoveryCollection,
  DiscoveryPage as BrentwoodDiscoveryPage,
  EmptyState,
  Panel,
} from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { collectionView } from '../lib/collection-view.js';
import { unwrap } from '../lib/api.js';
import { loadDeployments } from '../lib/learner-data.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';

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
        programs: page.items.filter((item) => item.status === 'published'),
        deployments,
        complete: !page.nextCursor && deployments.complete,
      };
    },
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
      <DiscoveryCollection title="Published programs">
        {discovery.data?.programs.map((program) => (
          <Panel key={program.id} title={program.title}>
            <p>{program.status}</p>
            <p>
              Program record <code>{program.id}</code>
            </p>
          </Panel>
        ))}
      </DiscoveryCollection>
      <DiscoveryCollection title="Deployed Classes">
        {discovery.data?.deployments.items.map((deployment) => (
          <Panel key={deployment.id} title={deployment.name}>
            <p>{deployment.state}</p>
            <p>
              Offering <code>{deployment.offeringVersionId}</code>
            </p>
            <Button asChild variant="outline">
              <Link
                to={learningDestination(
                  recordPath({ kind: 'offering', deploymentId: deployment.id }),
                  context,
                )}
              >
                View Classes
              </Link>
            </Button>
          </Panel>
        ))}
      </DiscoveryCollection>
    </BrentwoodDiscoveryPage>
  );
}
