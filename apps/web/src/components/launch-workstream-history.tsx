import { Button, Panel, QueryState, Stack } from '@becomuna/brentwood';
import { useState } from 'react';
import type { paths } from '@becomuna/sdk';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDateTime } from '../lib/format.js';

const streamPath =
  '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/workstreams/{workstream}' as const;
type Target = paths[typeof streamPath]['get']['parameters']['path'];
type Definition =
  paths[typeof streamPath]['get']['responses'][200]['content']['application/json']['definitions'][number];

export function LaunchWorkstreamHistory({
  target,
  revision,
  definitions,
}: {
  target: Target;
  revision: number;
  definitions: Definition[];
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': target.organizationId };
  const [cursor, setCursor] = useState<string>();
  const [outputCursor, setOutputCursor] = useState<string>();
  const history = useSdkQuery(
    JSON.stringify([scopeKey, 'launch-history', target, revision, cursor]),
    async (signal) =>
      unwrap(
        await client.GET(`${streamPath}/brief-revisions`, {
          headers,
          signal,
          params: {
            path: target,
            query: { limit: 20, ...(cursor ? { cursor } : {}) },
          },
        }),
      ),
  );
  const outputs = useSdkQuery(
    JSON.stringify([
      scopeKey,
      'launch-outputs',
      target,
      revision,
      outputCursor,
    ]),
    async (signal) =>
      unwrap(
        await client.GET(`${streamPath}/outputs`, {
          headers,
          signal,
          params: {
            path: target,
            query: {
              limit: 20,
              ...(outputCursor ? { cursor: outputCursor } : {}),
            },
          },
        }),
      ),
  );
  const label = (path: string) =>
    definitions.find((definition) => definition.path === path)?.label ?? path;
  return (
    <Stack>
      <Panel title="Brief revision history">
        <QueryState
          loading={history.loading ? 'Loading revisions.' : undefined}
          error={
            history.error instanceof Error ? history.error.message : undefined
          }
          onRetry={() => void history.refetch()}
        >
          {history.data?.items.length === 0 ? <p>No saved revisions.</p> : null}
          <ul className="workspace-list">
            {history.data?.items.map((item) => (
              <li key={item.id}>
                <strong>Revision {item.revision}</strong>
                <small>{formatDateTime(item.createdAt)}</small>
                <span>
                  {item.proposalId ? 'Applied proposal' : 'Manual revision'}
                </span>
                <p>
                  Changed:{' '}
                  {Object.keys(item.changes.set).map(label).join(', ') ||
                    'None'}
                </p>
                {item.changes.clear.length ? (
                  <p>Cleared: {item.changes.clear.map(label).join(', ')}</p>
                ) : null}
              </li>
            ))}
          </ul>
          <div className="action-row">
            <Button
              variant="outline"
              disabled={!cursor || history.loading}
              onClick={() => setCursor(undefined)}
            >
              First page
            </Button>
            <Button
              variant="outline"
              disabled={!history.data?.nextCursor || history.loading}
              onClick={() => setCursor(history.data?.nextCursor || undefined)}
            >
              Next page
            </Button>
          </div>
        </QueryState>
      </Panel>
      <Panel title="Linked deliverables">
        <QueryState
          loading={outputs.loading ? 'Loading outputs.' : undefined}
          error={
            outputs.error instanceof Error ? outputs.error.message : undefined
          }
          onRetry={() => void outputs.refetch()}
        >
          {outputs.data?.items.length === 0 ? (
            <p>No canonical deliverables have been linked yet.</p>
          ) : null}
          <ul className="workspace-list">
            {outputs.data?.items.map((item) => (
              <li key={item.id}>
                <strong>{item.kind.replaceAll('_', ' ')}</strong>
                <span>From brief revision {item.briefRevision}</span>
                <small>Record reference: {item.outputId}</small>
              </li>
            ))}
          </ul>
          <div className="action-row">
            <Button
              variant="outline"
              disabled={!outputCursor || outputs.loading}
              onClick={() => setOutputCursor(undefined)}
            >
              First page
            </Button>
            <Button
              variant="outline"
              disabled={!outputs.data?.nextCursor || outputs.loading}
              onClick={() =>
                setOutputCursor(outputs.data?.nextCursor || undefined)
              }
            >
              Next page
            </Button>
          </div>
        </QueryState>
      </Panel>
    </Stack>
  );
}
