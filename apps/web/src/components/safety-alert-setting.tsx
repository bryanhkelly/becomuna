import { Notice, Panel, QueryState, Stack } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { formatDate } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { ReviewedSwitch, type SwitchReview } from './reviewed-switch.js';

/** Turns safety alerts on after a qualified review, or off at any time. */
export function SafetyAlertSetting({
  organizationId,
}: {
  organizationId: string;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const path = { organizationId };
  const setting = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:safety-alerts`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/safety-alert-setting',
          { headers, signal, params: { path } },
        ),
      ),
  );
  const current = setting.data;
  const save = async (body: SwitchReview) =>
    unwrap(
      await client.PUT(
        '/api/v1/organizations/{organizationId}/safety-alert-setting',
        { headers, params: { path }, body },
      ),
    );
  return (
    <Panel
      title="Safety alerts"
      description="Lets learners tell your safeguarding team something privately and get a reply. Guardians cannot see it."
    >
      <QueryState
        loading={
          setting.loading && !current ? 'Loading safety alerts.' : undefined
        }
        error={
          setting.error && !current
            ? 'The safety alert setting could not be read.'
            : undefined
        }
        onRetry={() => void setting.refetch()}
      >
        {current?.enabled ? (
          <Stack>
            <Notice tone="success">
              {`Safety alerts are on. Reviewed by ${current.reviewerName ?? ''}, ${current.reviewerRole ?? ''}${current.reviewedOn ? `, on ${formatDate(current.reviewedOn)}` : ''}.`}
            </Notice>
            {current.ready ? null : (
              <Notice tone="attention">
                No program has two safeguarding team members now, so learners
                cannot send alerts.
              </Notice>
            )}
            <ReviewedSwitch
              name="safety alerts"
              on
              save={save}
              refresh={setting.refetch}
            />
          </Stack>
        ) : current?.ready ? (
          <Stack>
            <Notice tone="attention">
              Before you turn this on, have someone qualified review your
              mandatory reporting duties and guardians’ rights to records.
            </Notice>
            <ReviewedSwitch
              name="safety alerts"
              on={false}
              save={save}
              refresh={setting.refetch}
            />
          </Stack>
        ) : current ? (
          <Notice tone="info">
            Safety alerts are off. First turn on safety reporting for a program,
            above.
          </Notice>
        ) : null}
      </QueryState>
    </Panel>
  );
}
