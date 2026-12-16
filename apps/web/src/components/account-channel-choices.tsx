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
import { OperationForm, formText } from '../components/operation-form.js';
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
          title="Communication preferences"
          description="Your saved communication choices. These do not change institutional policy."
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
        <Panel title="Set channel preference">
          <OperationForm
            fields={[
              {
                name: 'channel',
                label: 'Channel',
                type: 'select',
                options: ['email', 'phone', 'mail'].map((value) => ({
                  value,
                  label: value,
                })),
                required: true,
              },
              {
                name: 'purpose',
                label: 'Purpose',
                required: true,
                validate: (value) =>
                  !formText(value).trim() || formText(value).length > 80
                    ? 'Enter a purpose of up to 80 characters.'
                    : undefined,
              },
              {
                name: 'state',
                label: 'Choice',
                type: 'select',
                options: [
                  { value: 'opted_in', label: 'Opt in' },
                  { value: 'opted_out', label: 'Opt out' },
                ],
                required: true,
              },
            ]}
            submitLabel="Save preference"
            onSubmit={async (values) => {
              const response = await client.PUT('/api/v1/me/channel-choices', {
                body: {
                  id: formText(values['idempotencyKey']),
                  channel: formText(values['channel']) as
                    'email' | 'phone' | 'mail',
                  purpose: formText(values['purpose']),
                  state: formText(values['state']) as 'opted_in' | 'opted_out',
                },
              });
              return unwrap(response);
            }}
            renderResult={() => null}
            successLabel="Communication preference saved."
            refresh={[choices.refetch]}
          />
        </Panel>
      </div>
    </>
  );
}
