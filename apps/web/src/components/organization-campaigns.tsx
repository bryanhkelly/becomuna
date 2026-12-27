import {
  Button,
  DirectoryTable,
  EmptyState,
  Panel,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { codeLabel, formatDateTime } from '../lib/format.js';
import { referenceError } from '../lib/organization-sections.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { recordPath } from '../lib/record-routes.js';
import { useAddressNames } from '../lib/use-address-name.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { DrawerAction } from './drawer-action.js';
import { formText, OperationForm } from './operation-form.js';
import { RecruitmentPanel } from './recruitment-panel.js';

/** Campaigns to people who agreed to hear from the organization, with the
 * prospects and lists they reach. */
export function OrganizationCampaigns({
  organizationId,
}: {
  organizationId: string;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const [cursor, setCursor] = useState<string>();
  const campaigns = useSdkQuery(
    `${scopeKey}:campaigns:${organizationId}:${cursor || 'first'}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/organizations/{organizationId}/campaigns', {
          headers,
          signal,
          params: {
            path: { organizationId },
            query: { limit: 50, ...(cursor ? { cursor } : {}) },
          },
        }),
      ),
  );
  const items = campaigns.data?.items ?? [];
  useAddressNames(campaigns.data?.items);
  // No read names sender identities, so an earlier campaign stands for its own.
  const senders = [
    ...new Map(items.map((item) => [item.senderId, item.title])),
  ].map(([value, title]) => ({ value, label: `Same as “${title}”` }));

  return (
    <Stack>
      <Panel
        title="Campaigns"
        description="Email to people who agreed to hear from this organization."
        actions={
          <DrawerAction
            label="New campaign"
            title="New campaign"
            description="This starts a draft. You write the message and schedule it on the campaign."
          >
            <OperationForm
              compact
              submitLabel="Create campaign"
              successLabel="Campaign created."
              renderResult={(campaign: { campaignId: string }) => (
                <Link
                  to={recordPath({
                    kind: 'campaign',
                    organizationId,
                    campaignId: campaign.campaignId,
                  })}
                >
                  Write the message
                </Link>
              )}
              refresh={[campaigns.refetch]}
              fields={[
                { name: 'title', label: 'Campaign title', required: true },
                ...(senders.length
                  ? [
                      {
                        name: 'sender',
                        label: 'Send from',
                        type: 'select' as const,
                        options: senders,
                      },
                    ]
                  : []),
                {
                  name: 'senderReference',
                  label: senders.length
                    ? 'Another sender’s reference'
                    : 'Sender reference',
                  description:
                    'The verified sender set up for this organization.',
                  required: senders.length === 0,
                  validate: referenceError,
                },
              ]}
              onSubmit={async (values) => {
                const senderId =
                  formText(values['senderReference']).trim() ||
                  formText(values['sender']);
                if (!senderId) throw new Error('Choose who it is sent from.');
                return unwrap(
                  await client.POST(
                    '/api/v1/organizations/{organizationId}/campaigns',
                    {
                      headers,
                      params: { path: { organizationId } },
                      body: {
                        id: values.idempotencyKey,
                        title: formText(values['title']).trim(),
                        senderId,
                      },
                    },
                  ),
                );
              }}
            />
          </DrawerAction>
        }
      >
        <DirectoryTable
          label="Campaigns"
          caption="Campaigns of this organization"
          rows={items}
          rowKey={(item) => item.id}
          columns={[
            {
              id: 'title',
              title: 'Campaign',
              render: (item) => (
                <Link
                  to={recordPath({
                    kind: 'campaign',
                    organizationId,
                    campaignId: item.id,
                  })}
                >
                  {item.title}
                </Link>
              ),
            },
            {
              id: 'state',
              title: 'Status',
              render: (item) => (
                <StatusBadge>{codeLabel(item.state)}</StatusBadge>
              ),
            },
            {
              id: 'scheduled',
              title: 'Scheduled',
              render: (item) =>
                formatDateTime(item.scheduledAt, { empty: 'Not scheduled' }),
            },
          ]}
          state={queryView(campaigns, 'Loading campaigns.')}
          onRetry={() => void campaigns.refetch()}
          empty={<EmptyState title="No campaigns yet" kind="records" />}
          pagination={
            <Pages
              first={Boolean(cursor)}
              next={campaigns.data?.nextCursor ?? undefined}
              onChange={setCursor}
            />
          }
        />
      </Panel>
      <RecruitmentPanel organizationId={organizationId} />
    </Stack>
  );
}

/** First and next page of a cursor-paged collection. */
export function Pages({
  first,
  next,
  onChange,
}: {
  first: boolean;
  next: string | undefined;
  onChange: (cursor: string | undefined) => void;
}) {
  return first || next ? (
    <>
      <Button
        type="button"
        variant="outline"
        disabled={!first}
        onClick={() => onChange(undefined)}
      >
        First page
      </Button>
      <Button
        type="button"
        variant="outline"
        disabled={!next}
        onClick={() => onChange(next)}
      >
        Next page
      </Button>
    </>
  ) : null;
}
