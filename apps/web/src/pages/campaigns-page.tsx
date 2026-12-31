import { momentOfInput } from '../lib/calendar-time.js';
import { useAddressName } from '../lib/use-address-name.js';
import { formatDateTime } from '../lib/format.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  CampaignDetailPage as BrentwoodCampaignDetailPage,
  type CampaignCancellationDraft,
  type CampaignDeliveryIntentDraft,
  type CampaignMessageVersionDraft,
  type CampaignScheduleDraft,
} from '@becomuna/brentwood/pages';
import { useParams } from 'react-router-dom';
import { formErrors, requiredError } from '../lib/administration-form.js';
import { unwrap } from '../lib/api.js';
import { useCommandForm } from '../lib/command-form.js';
import { organizationSectionPath } from '../lib/organization-sections.js';
import { queryView } from '../lib/page-state.js';
import { choiceNote, listedChoices } from '../lib/listed-choices.js';
import { useSdkQuery } from '../lib/query.js';
import { useRecordChoices } from '../lib/record-choice-queries.js';
import { choiceDescription } from '../lib/record-choices.js';
import { useSession } from '../lib/session.js';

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
      const scheduledAt = momentOfInput(draft.scheduledAt);
      if (!scheduledAt || scheduledAt.getTime() <= Date.now()) {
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
  const lists = useRecordChoices(
    organizationId,
    'recruitment_list',
    Boolean(draft),
  );
  const senders = useRecordChoices(organizationId, 'sender');
  const sender = senders.data?.items.find(
    (item) => item.id === campaign?.senderId,
  );
  return (
    <BrentwoodCampaignDetailPage
      presentation="record"
      frameId="main-content"
      title={campaign?.title || 'Campaign details'}
      campaignsHref={organizationSectionPath(organizationId, 'communications')}
      record={queryView(record, 'Loading campaign.')}
      onRetryRecord={() => void record.refetch()}
      {...(campaign
        ? {
            campaign: {
              state: campaign.state,
              sender:
                sender?.label ??
                (senders.loading
                  ? 'Loading sender'
                  : 'Sender name unavailable'),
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
      {...(draft && message.data && !message.error
        ? {
            schedule: {
              ...schedule,
              choices: {
                listId: listedChoices(lists, ({ items }) =>
                  items.map((item) => ({
                    value: item.id,
                    label: item.label,
                    description: choiceDescription(item, 'recruitment_list'),
                  })),
                ),
              },
            },
          }
        : {})}
      {...(scheduled
        ? {
            delivery: {
              ...delivery,
              // No read names a scheduled campaign's recipients yet.
              choices: {
                recipientId: choiceNote(
                  'Recipients cannot be listed here yet.',
                ),
              },
            },
          }
        : {})}
      {...(draft || scheduled ? { cancellation } : {})}
    />
  );
}
