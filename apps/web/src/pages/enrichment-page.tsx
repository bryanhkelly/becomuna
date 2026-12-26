import { EnrichmentProgramsPage as EnrichmentView } from '@becomuna/brentwood/pages';
import { unwrap } from '../lib/api.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

const blueprintLabels: Record<string, string> = {
  summer_camp: 'Summer camp',
  after_school_enrichment: 'After-school enrichment',
  youth_enrichment: 'Youth enrichment',
  summer_academic_session: 'Summer academic session',
};

export function EnrichmentPage() {
  const { client, headers, scopeKey, operationId } = useScopedSdk();
  const seasons = useSdkQuery(
    `${scopeKey}:enrichment:${operationId ?? 'all'}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/enrichment-seasons', {
          headers,
          signal,
          params: {
            query: operationId ? { operationId } : {},
          },
        }),
      ),
  );
  return (
    <EnrichmentView
      frameId="main-content"
      catalog={{
        classes: queryView(seasons, 'Loading enrichment seasons.'),
        items: (seasons.data?.items ?? []).map((item) => ({
          id: item.classId,
          programTitle: item.title,
          blueprint: blueprintLabels[item.blueprintCode] ?? item.blueprintCode,
          deployment: item.deploymentName,
          classTitle: item.classTitle,
          registrationOpen: item.registrationOpen ? 'Open' : 'Closed',
          ...(item.registrationOpen
            ? { registrationHref: item.registrationHref }
            : {}),
        })),
        onRetry: () => void seasons.refetch(),
      }}
    />
  );
}
