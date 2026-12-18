import {
  Notice,
  Panel,
  RecordList,
  RecordRow,
  StatusBadge,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { unwrap } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { readableCode, stateTone } from '../../lib/person-record.js';
import { useSdkQuery } from '../../lib/query.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { CollectionState } from '../collection-state.js';

const emailStatusNotice = {
  usable: undefined,
  none: 'This person has no verified email address, so no notification email is sent.',
  blocked:
    'Email to this address bounced, was marked as spam or is suppressed, so no notification email is sent until the address changes.',
} as const;

const classLabel: Record<string, string> = {
  security: 'Security',
  emergency: 'Emergency',
  transactional: 'Receipt or record',
  action_required: 'Needs attention',
  activity: 'Update',
};

/**
 * For people who manage this person: whether their notification email can
 * be sent and what happened to the latest messages. Titles only; no content.
 */
export function PersonNotificationEmail({
  organizationId,
  personId,
}: {
  organizationId: string;
  personId: string;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = useMemo(
    () => ({ 'x-becomuna-organization': organizationId }),
    [organizationId],
  );
  const deliveries = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:person:${personId}:notification-deliveries`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/people/{personId}/notification-deliveries',
          { signal, headers, params: { path: { organizationId, personId } } },
        ),
      ),
  );
  const status = deliveries.data?.emailStatus;
  const notice = status ? emailStatusNotice[status] : undefined;
  return (
    <Panel
      title="Notification email"
      description="Whether this person's notification email can be sent, and what happened to the latest messages."
    >
      {notice ? <Notice tone="attention">{notice}</Notice> : null}
      <CollectionState
        query={{
          ...deliveries,
          data: deliveries.data ? { complete: true } : undefined,
        }}
        itemCount={deliveries.data?.items.length ?? 0}
        loadingLabel="Loading notification email."
        emptyLabel="No notification email yet"
        incompleteLabel="Only the 50 most recent messages are shown."
      >
        <RecordList label="Notification email" presentation="plain">
          {deliveries.data?.items.map((item) => (
            <RecordRow
              key={item.deliveryId}
              title={item.title ?? 'Notification'}
              detail={[
                formatDateTime(item.createdAt),
                item.messageClass
                  ? (classLabel[item.messageClass] ?? item.messageClass)
                  : null,
                item.attempts > 1 ? `${item.attempts} attempts` : null,
                item.lastReason ? readableCode(item.lastReason) : null,
              ]
                .filter(Boolean)
                .join(' · ')}
              status={
                <StatusBadge tone={stateTone(item.state)}>
                  {readableCode(item.state)}
                </StatusBadge>
              }
            />
          ))}
        </RecordList>
      </CollectionState>
    </Panel>
  );
}
