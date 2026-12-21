import {
  ActionDialog,
  Button,
  Notice,
  Panel,
  QueryState,
  RecordFacts,
} from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useBrentwoodConfirmation } from '../lib/use-brentwood-confirmation.js';
import { MutationNotice } from './mutation-notice.js';
import { OrganizationNativeMediaUsage } from './organization-native-media-usage.js';

const stateLabel = {
  inactive: 'Not activated',
  active: 'Active',
  revoked: 'Revoked',
} as const;

/**
 * Activation of Becomuna's hosted online video for one organization. The
 * hosting binding is deployment configuration; this panel only records the
 * organization's consent to use it, or revokes it.
 */
export function OrganizationNativeMediaPanel({
  organizationId,
}: {
  organizationId: string;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const account = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:native-media`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/native-media',
          {
            headers,
            signal,
            params: { path: { organizationId } },
          },
        ),
      ),
  );
  const usage = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:native-media-usage`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/native-media/usage',
          { headers, signal, params: { path: { organizationId } } },
        ),
      ),
  );
  const change = useSdkMutation<unknown>();
  const confirmation = useBrentwoodConfirmation();
  const data = account.data;

  function activate() {
    void change.execute(
      async () =>
        unwrap(
          await client.PUT(
            '/api/v1/organizations/{organizationId}/native-media',
            { headers, params: { path: { organizationId } } },
          ),
        ),
      { intent: 'activate', refresh: [account.refetch] },
    );
  }

  function setCap(monthlyParticipantMinutes: number | null) {
    const revision = usage.data?.revision ?? 0;
    void change.execute(
      async () =>
        unwrap(
          await client.PUT(
            '/api/v1/organizations/{organizationId}/native-media/usage',
            {
              headers,
              params: { path: { organizationId } },
              body: { monthlyParticipantMinutes, revision },
            },
          ),
        ),
      {
        intent: `usage-cap:${String(monthlyParticipantMinutes)}:${String(revision)}`,
        refresh: [usage.refetch],
      },
    );
  }

  async function revoke() {
    const confirmed = await confirmation.ask(
      'Revoke online video? Every open video room closes and every connection ends. Sessions keep their schedule and attendance.',
    );
    if (!confirmed) return;
    await change.execute(
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/organizations/{organizationId}/native-media/revoke',
            { headers, params: { path: { organizationId } } },
          ),
        ),
      { intent: 'revoke', refresh: [account.refetch] },
    );
  }

  return (
    <Panel
      title="Online video"
      description="Becomuna-hosted video rooms for online and blended class sessions."
    >
      <QueryState
        loading={account.loading && !data ? 'Reading online video.' : undefined}
        error={
          !data && account.error instanceof Error
            ? account.error.message
            : undefined
        }
        onRetry={() => void account.refetch()}
      >
        {data ? (
          <>
            {!data.configured ? (
              <Notice tone="info">
                Online video hosting is not configured for this organization.
              </Notice>
            ) : null}
            <RecordFacts
              columns={3}
              items={[
                { id: 'state', label: 'State', value: stateLabel[data.state] },
                {
                  id: 'activated',
                  label: 'Activated',
                  value: formatDateTime(data.activatedAt),
                },
                {
                  id: 'revoked',
                  label: 'Revoked',
                  value: formatDateTime(data.revokedAt),
                },
              ]}
            />
            <div className="action-row">
              {data.state !== 'active' ? (
                <Button
                  type="button"
                  loading={change.pending}
                  disabled={change.pending || !data.configured}
                  onClick={activate}
                >
                  Activate online video
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  loading={change.pending}
                  disabled={change.pending}
                  onClick={() => void revoke()}
                >
                  Revoke online video
                </Button>
              )}
            </div>
            {usage.data ? (
              <OrganizationNativeMediaUsage
                key={usage.data.revision}
                usage={usage.data}
                pending={change.pending}
                onSetCap={setCap}
              />
            ) : null}
            <MutationNotice
              error={change.error}
              refreshError={change.refreshError}
              accepted={
                change.accepted ? 'The online video setting was saved.' : null
              }
            />
          </>
        ) : null}
      </QueryState>
      <ActionDialog {...confirmation.dialog} />
    </Panel>
  );
}
