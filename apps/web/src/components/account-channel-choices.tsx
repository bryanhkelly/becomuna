import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  Button,
  DirectoryTable,
  Inline,
  EmptyState,
  Panel,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';

type ChannelChoice = {
  id: string;
  channel: string;
  purpose: string;
  state: string;
};

export function AccountChannelChoices() {
  const { client, scopeKey } = useScopedSdk();
  const [cursor, setCursor] = useState<string>();
  const choices = useSdkQuery(
    `${scopeKey}:account-channel-choices:${cursor ?? 'first'}`,
    async (signal) => {
      const response = await client.GET('/api/v1/me/channel-choices', {
        signal,
        params: { query: { limit: 25, ...(cursor ? { cursor } : {}) } },
      });
      return unwrap(response);
    },
  );
  const columns = useMemo<DirectoryColumn<ChannelChoice>[]>(
    () => [
      { id: 'channel', title: 'Channel', render: (item) => item.channel },
      { id: 'purpose', title: 'Purpose', render: (item) => item.purpose },
      { id: 'state', title: 'State', render: (item) => item.state },
    ],
    [],
  );

  return (
    <>
      <div className="operations-grid">
        <Panel
          title="Saved choices"
          description="Every communication choice saved for your account, including those made outside this page. These do not change institutional policy."
        >
          <DirectoryTable
            label="Channel choices"
            caption="Persisted communication preferences returned by the API."
            rows={choices.data?.items || []}
            columns={columns}
            rowKey={(item) => item.id}
            loading={choices.loading ? 'Loading preferences.' : false}
            {...(choices.error instanceof Error
              ? { error: choices.error.message }
              : {})}
            onRetry={() => void choices.refetch()}
            empty={
              <EmptyState title="No channel choices found" kind="records" />
            }
          />
          <Inline>
            <Button
              type="button"
              variant="secondary"
              disabled={!cursor || choices.loading}
              onClick={() => setCursor(undefined)}
            >
              First page
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={!choices.data?.nextCursor || choices.loading}
              onClick={() => setCursor(choices.data?.nextCursor ?? undefined)}
            >
              Next page
            </Button>
          </Inline>
        </Panel>
      </div>
    </>
  );
}
