import { Notice, Panel, QueryState, Stack } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { formatDate } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formText, OperationForm } from './operation-form.js';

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
  const save = async (body: {
    enabled: boolean;
    reviewerName?: string;
    reviewerRole?: string;
    reviewedOn?: string;
    idempotencyKey: string;
  }) =>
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
            <OperationForm
              compact
              fields={[]}
              submitLabel="Turn safety alerts off"
              submitTone="danger"
              onSubmit={(values) =>
                save({
                  enabled: false,
                  idempotencyKey: formText(values['idempotencyKey']),
                })
              }
              onSuccess={() => setting.refetch()}
            />
          </Stack>
        ) : current?.ready ? (
          <Stack>
            <Notice tone="attention">
              Before you turn this on, have someone qualified review your
              mandatory reporting duties and guardians’ rights to records.
            </Notice>
            <OperationForm
              fields={[
                {
                  name: 'reviewerName',
                  label: 'Who reviewed it',
                  required: true,
                },
                {
                  name: 'reviewerRole',
                  label: 'Their role or qualification',
                  required: true,
                },
                {
                  name: 'reviewedOn',
                  label: 'Date reviewed (YYYY-MM-DD)',
                  required: true,
                  validate: (value) =>
                    /^\d{4}-\d{2}-\d{2}$/.test(formText(value))
                      ? undefined
                      : 'Enter the date as YYYY-MM-DD.',
                },
              ]}
              submitLabel="Turn safety alerts on"
              onSubmit={(values) =>
                save({
                  enabled: true,
                  reviewerName: formText(values['reviewerName']).trim(),
                  reviewerRole: formText(values['reviewerRole']).trim(),
                  reviewedOn: formText(values['reviewedOn']),
                  idempotencyKey: formText(values['idempotencyKey']),
                })
              }
              onSuccess={() => setting.refetch()}
            />
          </Stack>
        ) : current ? (
          <Notice tone="info">
            Safety alerts are off. They need a program with safety reporting set
            up and at least two people on its safeguarding team.
          </Notice>
        ) : null}
      </QueryState>
    </Panel>
  );
}
