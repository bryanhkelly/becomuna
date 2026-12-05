import {
  EmptyState,
  PageFrame,
  PageHeader,
  QueryState,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';

export function WebsiteTemplatesPage() {
  const { scopeKey } = useSession();
  return <ScopedWebsiteTemplates key={scopeKey} />;
}

function ScopedWebsiteTemplates() {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const templates = useSdkQuery(
    `${scopeKey}:website-templates`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/website-templates', { headers, signal }),
      ),
  );
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Launch Studio"
        title="Website templates"
        subtitle="Available versioned website templates. Selection and publication require an authorized site and revision."
      />
      <QueryState
        loading={templates.loading ? 'Loading templates.' : undefined}
        error={
          templates.error instanceof Error ? templates.error.message : undefined
        }
        onRetry={() => void templates.refetch()}
        isEmpty={!templates.loading && templates.data?.length === 0}
        empty={<EmptyState title="No available templates" kind="records" />}
      >
        <div className="operations-grid">
          {templates.data?.map((template) => (
            <WorkspacePanel
              key={template.id}
              title={template.name}
              description={template.code}
            >
              <p>
                Template version: <code>{template.versionId}</code>
              </p>
            </WorkspacePanel>
          ))}
        </div>
      </QueryState>
    </PageFrame>
  );
}
