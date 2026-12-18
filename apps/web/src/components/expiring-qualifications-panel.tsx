import {
  Notice,
  Panel,
  RecordList,
  RecordRow,
  StatusBadge,
} from '@becomuna/brentwood';
import { useMemo } from 'react';
import { unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { formatDate } from '../lib/format.js';
import {
  daysUntil,
  personRecordHref,
  readableCode,
} from '../lib/person-record.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

const windowDays = 60;

/**
 * Verified licenses, certifications and clearances that have expired or
 * expire within 60 days, for people the viewer manages.
 */
export function ExpiringQualificationsPanel({
  organizationId,
}: {
  organizationId: string;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = useMemo(
    () => ({ 'x-becomuna-organization': organizationId }),
    [organizationId],
  );
  const expiring = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:expiring-qualifications:${windowDays}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/expiring-qualifications',
          {
            signal,
            headers,
            params: {
              path: { organizationId },
              query: { withinDays: windowDays },
            },
          },
        ),
      ),
  );
  return (
    <Panel
      title="Expiring professional records"
      description="Verified licenses, certifications and clearances that have expired or expire within 60 days."
    >
      {expiring.error ? (
        <Notice tone="danger">
          {requestErrorMessage(
            expiring.error,
            'Expiring professional records could not be loaded.',
          )}
        </Notice>
      ) : (
        <RecordList
          label="Expiring professional records"
          presentation="plain"
          empty={
            expiring.loading
              ? 'Loading professional records.'
              : 'Nothing expires in the next 60 days.'
          }
        >
          {(expiring.data?.items ?? []).map((item) => {
            const days = daysUntil(item.validTo);
            return (
              <RecordRow
                key={item.qualificationId}
                title={`${item.givenName} ${item.familyName}`}
                href={`${personRecordHref(organizationId, item.personId)}?section=teaching`}
                context={item.title ?? readableCode(item.kind)}
                detail={`Valid to ${formatDate(item.validTo)}`}
                status={
                  <StatusBadge tone={item.expired ? 'danger' : 'attention'}>
                    {item.expired
                      ? 'Expired'
                      : days <= 0
                        ? 'Expires today'
                        : `${days} days left`}
                  </StatusBadge>
                }
              />
            );
          })}
        </RecordList>
      )}
    </Panel>
  );
}
