import {
  Button,
  EmptyState,
  Notice,
  Panel,
  QueryState,
  StatusBadge,
} from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { checkoutDestination, formatPrice } from '../lib/learner-purchase.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

const accountLabels = {
  onboarding: 'Setup not finished',
  restricted: 'Provider needs more information',
  active: 'Payouts active',
} as const;

/** Seller payouts: Becomuna collects each online sale as merchant of record
 * and transfers the seller's share, less the platform fee, to the
 * organization's connected provider account after a holding period. */
export function SellerPayoutsPanel({
  organizationId,
  canManage,
}: {
  organizationId: string;
  canManage: boolean;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const path = { params: { path: { organizationId } } };
  const account = useSdkQuery(
    `${scopeKey}:payout-account:${organizationId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/payout-account',
          { headers, signal, ...path },
        ),
      ),
  );
  const transfers = useSdkQuery(
    `${scopeKey}:seller-transfers:${organizationId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/seller-transfers',
          { headers, signal, ...path },
        ),
      ).items,
  );
  const onboarding = useSdkMutation<string>();

  const startOnboarding = () =>
    void onboarding.execute(
      async () => {
        const link = unwrap(
          await client.POST(
            '/api/v1/organizations/{organizationId}/payout-account/onboarding',
            { headers, ...path },
          ),
        );
        const url = checkoutDestination(link.onboardingUrl);
        if (!url) throw new Error('The payout setup page could not be opened.');
        return url;
      },
      {
        intent: `payout-onboarding:${organizationId}`,
        onAccepted: (url) => window.location.assign(url),
      },
    );

  const current = account.data?.account;
  return (
    <Panel
      title="Payouts"
      description="Becomuna collects each online sale and pays your organization's share, less the platform fee, to your payout account after a holding period. Refunds made after a payout are taken back from it."
    >
      <QueryState
        loading={account.loading ? 'Loading payout account.' : undefined}
        error={
          account.error instanceof Error ? account.error.message : undefined
        }
        onRetry={() => void account.refetch()}
      >
        {account.data && !account.data.available ? (
          <Notice tone="info">Online payouts are not available yet.</Notice>
        ) : (
          <>
            {current ? (
              <p>
                <StatusBadge
                  tone={current.state === 'active' ? 'success' : 'attention'}
                >
                  {accountLabels[current.state]}
                </StatusBadge>{' '}
                <small>
                  Platform fee {(current.feeBasisPoints / 100).toFixed(2)}% ·
                  Checked {formatDateTime(current.updatedAt)}
                </small>
              </p>
            ) : (
              <p>No payout account yet. Sales are held until one is active.</p>
            )}
            {onboarding.error ? (
              <Notice tone="danger" announcement="assertive">
                {onboarding.error instanceof Error
                  ? onboarding.error.message
                  : 'Payout setup could not be opened.'}
              </Notice>
            ) : null}
            {canManage && current?.state !== 'active' ? (
              <Button
                type="button"
                disabled={onboarding.pending}
                onClick={startOnboarding}
              >
                {onboarding.pending
                  ? 'Opening payout setup…'
                  : current
                    ? 'Continue payout setup'
                    : 'Set up payouts'}
              </Button>
            ) : null}
          </>
        )}
      </QueryState>
      <QueryState
        loading={transfers.loading ? 'Loading payouts.' : undefined}
        error={
          transfers.error instanceof Error ? transfers.error.message : undefined
        }
        onRetry={() => void transfers.refetch()}
        isEmpty={!transfers.loading && transfers.data?.length === 0}
        empty={
          <EmptyState
            title="No payouts yet"
            description="Each paid sale appears here once its share is transferred."
            kind="records"
          />
        }
      >
        <ul className="workspace-list">
          {transfers.data?.map((transfer) => (
            <li key={transfer.transferId}>
              <strong>{formatPrice(transfer.net, transfer.currency)}</strong>
              <small>
                Sale {formatPrice(transfer.gross, transfer.currency)} · Fee{' '}
                {formatPrice(transfer.fee, transfer.currency)}
                {Number(transfer.reversed) > 0
                  ? ` · Taken back for refunds ${formatPrice(transfer.reversed, transfer.currency)}`
                  : ''}{' '}
                · {formatDateTime(transfer.createdAt)} · Order{' '}
                <code>{transfer.orderId}</code>
              </small>
            </li>
          ))}
        </ul>
      </QueryState>
    </Panel>
  );
}
