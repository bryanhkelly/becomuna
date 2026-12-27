import { useAddressName, useAddressNames } from '../lib/use-address-name.js';
import { formatDateTime } from '../lib/format.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  CampaignDetailPage as BrentwoodCampaignDetailPage,
  CampaignsPage as BrentwoodCampaignsPage,
  type CampaignCancellationDraft,
  type CampaignCreationDraft,
  type CampaignDeliveryIntentDraft,
  type CampaignMessageVersionDraft,
  type CampaignScheduleDraft,
} from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { formErrors, requiredError } from '../lib/administration-form.js';
import { unwrap } from '../lib/api.js';
import { useCommandForm } from '../lib/command-form.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { recordPath } from '../lib/record-routes.js';
import { RecruitmentPanel } from '../components/recruitment-panel.js';

export function CampaignsPage() {
  const { organizationId = '' } = useParams();
  const { scopeKey } = useSession();
  return (
    <>
      <CampaignDirectory
        key={`${scopeKey}:${organizationId}`}
        organizationId={organizationId}
      />
      <RecruitmentPanel
        key={`${scopeKey}:recruitment:${organizationId}`}
        organizationId={organizationId}
      />
    </>
  );
}

function CampaignDirectory({ organizationId }: { organizationId: string }) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const [cursor, setCursor] = useState<string>();
  const records = useSdkQuery(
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
  useAddressNames(records.data?.items);
  const create = useCommandForm<CampaignCreationDraft>({
    initial: { title: '', senderId: '' },
    validate: (draft) =>
      formErrors<CampaignCreationDraft>({
        title: requiredError(draft.title.trim()),
        senderId: requiredError(draft.senderId.trim()),
      }),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.POST('/api/v1/organizations/{organizationId}/campaigns', {
          headers,
          params: { path: { organizationId } },
          body: {
            id: idempotencyKey,
            title: draft.title.trim(),
            senderId: draft.senderId.trim(),
          },
        }),
      ),
    onAccepted: () => {
      setCursor(undefined);
      void records.refetch();
    },
  });
  return (
    <BrentwoodCampaignsPage
      presentation="records"
      frameId="main-content"
      organizationHref={recordPath({
        kind: 'organization',
        organizationId: organizationId,
      })}
      campaigns={queryView(records, 'Loading campaigns.')}
      items={(records.data?.items || []).map((item) => ({
        id: item.id,
        title: item.title,
        href: recordPath({
          kind: 'campaign',
          organizationId: organizationId,
          campaignId: item.id,
        }),
        state: item.state,
        scheduled: item.scheduledAt
          ? formatDateTime(item.scheduledAt)
          : 'Not scheduled',
      }))}
      onRetry={() => void records.refetch()}
      canGoToFirstPage={Boolean(cursor) && !records.loading}
      canGoToNextPage={Boolean(records.data?.nextCursor) && !records.loading}
      onFirstPage={() => setCursor(undefined)}
      onNextPage={() => setCursor(records.data?.nextCursor || undefined)}
      {...(records.data && !records.error ? { create } : {})}
    />
  );
}

export function CampaignDetailPage() {
  const { organizationId = '', campaignId = '' } = useParams();
  const { scopeKey } = useSession();
  return (
    <CampaignDetail
      key={`${scopeKey}:${organizationId}:${campaignId}`}
      organizationId={organizationId}
      campaignId={campaignId}
    />
  );
}

function CampaignDetail({
  organizationId,
  campaignId,
}: {
  organizationId: string;
  campaignId: string;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const params = { path: { organizationId, campaignId } };
  const key = `${scopeKey}:campaign:${organizationId}:${campaignId}`;
  const record = useSdkQuery(key, async (signal) =>
    unwrap(
      await client.GET(
        '/api/v1/organizations/{organizationId}/campaigns/{campaignId}',
        { headers, params, signal },
      ),
    ),
  );
  const message = useSdkQuery(`${key}:message`, async (signal) =>
    unwrap(
      await client.GET(
        '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/message',
        { headers, params, signal },
      ),
    ),
  );
  function refresh() {
    void record.refetch();
    void message.refetch();
  }
  const nextRevision = String((message.data?.revision ?? 0) + 1);
  const messageVersion = useCommandForm<CampaignMessageVersionDraft>({
    initial: { revision: nextRevision, subject: '', bodyText: '' },
    // The next revision follows the loaded message version.
    draftKey: String(message.data?.revision ?? 'initial'),
    validate: (draft) =>
      formErrors<CampaignMessageVersionDraft>({
        revision: requiredError(draft.revision),
        subject: requiredError(draft.subject),
        bodyText: requiredError(draft.bodyText),
      }),
    submit: async (draft, idempotencyKey) =>
      unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/message',
          {
            headers,
            params,
            body: {
              id: idempotencyKey,
              revision: Number(draft.revision),
              subject: draft.subject,
              bodyText: draft.bodyText,
            },
          },
        ),
      ),
    onAccepted: refresh,
  });
  const schedule = useCommandForm<CampaignScheduleDraft>({
    initial: { listId: '', scheduledAt: '', confirmed: false },
    accepted: 'Campaign scheduled. No delivery receipt has been established.',
    validate: (draft) =>
      formErrors<CampaignScheduleDraft>({
        listId: requiredError(draft.listId),
        scheduledAt: requiredError(draft.scheduledAt),
        confirmed: undefined,
      }),
    submit: async (draft) => {
      if (!draft.confirmed) {
        throw new Error('Confirm campaign details first.');
      }
      const scheduledAt = new Date(draft.scheduledAt);
      if (
        !Number.isFinite(scheduledAt.getTime()) ||
        scheduledAt.getTime() <= Date.now()
      ) {
        throw new Error('Choose a future date and time.');
      }
      return unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/schedule',
          {
            headers,
            params,
            body: {
              listId: draft.listId.trim(),
              scheduledAt: scheduledAt.toISOString(),
            },
          },
        ),
      );
    },
    onAccepted: refresh,
  });
  const delivery = useCommandForm<CampaignDeliveryIntentDraft>({
    initial: { recipientId: '', confirmed: false },
    accepted: 'Delivery decision recorded, not provider acceptance.',
    validate: (draft) =>
      formErrors<CampaignDeliveryIntentDraft>({
        recipientId: requiredError(draft.recipientId),
        confirmed: undefined,
      }),
    submit: async (draft, idempotencyKey) => {
      if (!draft.confirmed) {
        throw new Error('Confirm delivery preparation first.');
      }
      return unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/delivery-intents',
          {
            headers,
            params,
            body: {
              recipientId: draft.recipientId.trim(),
              deliveryId: idempotencyKey,
            },
          },
        ),
      );
    },
    onAccepted: refresh,
  });
  const cancellation = useCommandForm<CampaignCancellationDraft>({
    initial: { confirmed: false },
    validate: () => ({}),
    submit: async (draft) => {
      if (!draft.confirmed) throw new Error('Confirm cancellation first.');
      return unwrap(
        await client.POST(
          '/api/v1/organizations/{organizationId}/campaigns/{campaignId}/cancellation',
          { headers, params },
        ),
      );
    },
    onAccepted: refresh,
  });
  const campaign = record.data;
  useAddressName(campaignId, campaign?.title);
  const loaded = campaign && !record.error;
  const draft = loaded && campaign.state === 'draft';
  const scheduled = loaded && campaign.state === 'scheduled';
  return (
    <BrentwoodCampaignDetailPage
      presentation="record"
      frameId="main-content"
      title={campaign?.title || 'Campaign details'}
      campaignsHref={`/organizations/${organizationId}/campaigns`}
      record={queryView(record, 'Loading campaign.')}
      onRetryRecord={() => void record.refetch()}
      {...(campaign
        ? {
            campaign: {
              state: campaign.state,
              sender: campaign.senderId,
              scheduled: campaign.scheduledAt
                ? formatDateTime(campaign.scheduledAt)
                : 'Not scheduled',
            },
          }
        : {})}
      {...(loaded
        ? {
            message: queryView(message, 'Loading message.'),
            onRetryMessage: () => void message.refetch(),
          }
        : {})}
      {...(message.data
        ? {
            currentMessage: {
              revision: String(message.data.revision),
              subject: message.data.subject,
              body: message.data.bodyText,
            },
          }
        : {})}
      {...(draft ? { messageVersion } : {})}
      {...(draft && message.data && !message.error ? { schedule } : {})}
      {...(scheduled ? { delivery } : {})}
      {...(draft || scheduled ? { cancellation } : {})}
    />
  );
}
