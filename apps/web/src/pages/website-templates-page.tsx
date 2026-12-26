import { WebsiteTemplatesPage as WebsiteTemplatesView } from '@becomuna/brentwood/pages';
import { unwrap } from '../lib/api.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

export function WebsiteTemplatesPage() {
  const { scopeKey } = useSession();
  return <ScopedWebsiteTemplates key={scopeKey} />;
}

function ScopedWebsiteTemplates() {
  const { client, headers, scopeKey } = useScopedSdk();
  const templates = useSdkQuery(
    `${scopeKey}:website-templates`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/website-templates', { headers, signal }),
      ),
  );
  return (
    <WebsiteTemplatesView
      frameId="main-content"
      templates={queryView(templates, 'Loading templates.')}
      items={(templates.data ?? []).map((template) => ({
        id: template.id,
        name: template.name,
        code: template.code,
        versionId: template.versionId,
      }))}
      onRetry={() => void templates.refetch()}
    />
  );
}
