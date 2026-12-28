import {
  ActionDialog,
  Button,
  Drawer,
  EmptyState,
  Notice,
  Panel,
  QueryState,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState, type ReactNode } from 'react';
import { requestErrorMessage } from '../lib/api-error.js';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import {
  checkoutDestination,
  formatPrice,
  isZeroAmount,
  pendingReconciliation,
} from '../lib/learner-purchase.js';
import { formText } from '../lib/operation-draft.js';
import { useMaterialSales } from '../lib/materials.js';
import { useTutoringSales } from '../lib/tutoring.js';
import { useOnlineSales } from '../lib/online-sales-queries.js';
import { invalidateSdkResource } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';
import { OperationForm } from './operation-form.js';

type Tone = 'success' | 'attention' | 'info' | 'neutral' | 'danger';

const disputeStates: Record<string, { label: string; tone: Tone }> = {
  warning_needs_response: { label: 'Inquiry needs a response', tone: 'danger' },
  warning_under_review: { label: 'Inquiry under review', tone: 'attention' },
  warning_closed: { label: 'Inquiry closed', tone: 'neutral' },
  needs_response: { label: 'Needs a response', tone: 'danger' },
  under_review: { label: 'Under review', tone: 'attention' },
  won: { label: 'Won', tone: 'success' },
  lost: { label: 'Lost', tone: 'danger' },
  prevented: { label: 'Prevented', tone: 'success' },
};

const accountStates: Record<string, string> = {
  onboarding: 'Setup not finished',
  restricted: 'Provider needs more information',
  active: 'Payouts active',
};

const readable = (code: string) => {
  const text = code.replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** What a sale was, when it was a material, and whether a download link was issued. */
const materialSale = (sale?: {
  title: string;
  firstDownloadedAt: string | null;
}) =>
  sale
    ? `${sale.title} · ${sale.firstDownloadedAt ? `Download link issued ${formatDateTime(sale.firstDownloadedAt)}` : 'No download link issued'} · `
    : null;

/** What a sale was, when it was tutoring, and how much of it was held. */
const tutoringSale = (sale?: {
  title: string;
  held: number;
  sessionCount: number;
}) =>
  sale
    ? `${sale.title} · ${sale.held} of ${sale.sessionCount} sessions held · `
    : null;

/** One finance list with its own read state. */
function FinanceList<T>({
  label,
  query,
  empty,
  children,
}: {
  label: string;
  query: {
    data: { items: readonly T[]; complete: boolean } | undefined;
    loading: boolean;
    error: unknown;
    refetch: () => Promise<void>;
  };
  empty: { title: string; description: string };
  children: (item: T) => ReactNode;
}) {
  return (
    <QueryState
      loading={query.loading ? `Loading ${label.toLowerCase()}.` : undefined}
      error={
        query.error == null
          ? undefined
          : requestErrorMessage(query.error, `${label} could not be loaded.`)
      }
      onRetry={() => void query.refetch().catch(() => undefined)}
      isEmpty={query.data?.complete === true && query.data.items.length === 0}
      empty={<EmptyState {...empty} kind="records" presentation="region" />}
    >
      {query.data?.complete === false ? (
        <Notice tone="attention">
          Only part of the collection could be loaded. Additional records may
          exist.
        </Notice>
      ) : null}
      <RecordList label={label} presentation="plain">
        {(query.data?.items ?? []).map((item) => children(item))}
      </RecordList>
    </QueryState>
  );
}

/** Program places people bought online: payments and refunds. Refunds go back
 * through the payment provider, and access ends only when finance reconciles
 * a refund the provider has settled. */
export function OnlineSalesPanel({
  organizationId,
  canAct,
}: {
  organizationId: string;
  canAct: boolean;
}) {
  const { client, scopeKey } = useScopedSdk();
  const { sales } = useOnlineSales(organizationId, true, ['sales']);
  const materials = useMaterialSales(organizationId);
  const tutoring = useTutoringSales(organizationId);
  const headers = { 'x-becomuna-organization': organizationId };
  const reconciliation = useSdkMutation<unknown>(
    JSON.stringify([scopeKey, organizationId]),
  );
  const refreshSales = () =>
    Promise.all([
      invalidateSdkResource(scopeKey, 'online-sales', [organizationId]),
      invalidateSdkResource(scopeKey, 'material-sales', [organizationId]),
      invalidateSdkResource(scopeKey, 'tutoring-sales', [organizationId]),
    ]).then(() => undefined);
  const [refunding, setRefunding] = useState<string>();
  const [confirming, setConfirming] = useState<{
    orderId: string;
    refundId: string;
  }>();
  const sale = sales.data?.items.find((item) => item.orderId === refunding);

  const reconcile = () => {
    if (!confirming) return;
    const { orderId, refundId } = confirming;
    void reconciliation.execute(
      async (idempotencyKey) =>
        unwrap(
          await client.POST('/api/v1/purchases/{orderId}/refund-allocations', {
            headers,
            params: { path: { orderId } },
            body: { refundId, idempotencyKey },
          }),
        ),
      {
        intent: `reconcile:${refundId}`,
        refresh: [refreshSales],
        onAccepted: () => setConfirming(undefined),
      },
    );
  };

  return (
    <Panel
      title="Online sales"
      description="Program places, tutoring and materials paid for online. A refund goes back to the original payment method. Once the provider confirms it, reconcile it to update the invoice; a full refund then ends the learner's access."
    >
      <MutationNotice
        error={reconciliation.error}
        refreshError={reconciliation.refreshError}
        accepted={reconciliation.accepted ? 'Refund reconciled.' : undefined}
      />
      {materials.data?.complete === false ||
      tutoring.data?.complete === false ? (
        <Notice tone="attention">
          Some material or tutoring sale details could not be loaded. Older
          sales may not show product details here.
        </Notice>
      ) : null}
      {materials.error || tutoring.error ? (
        <Notice tone="attention">
          Some product details could not be loaded. Payment records remain
          available.
        </Notice>
      ) : null}
      <FinanceList
        label="Online sales"
        query={sales}
        empty={{
          title: 'No online sales',
          description:
            'Program places, tutoring and materials paid for online appear here.',
        }}
      >
        {(item) => (
          <RecordRow
            key={item.paymentId}
            title={formatPrice(item.paid, item.currency)}
            status={
              <StatusBadge
                tone={item.lineState === 'refunded' ? 'neutral' : 'success'}
              >
                {readable(item.lineState)}
              </StatusBadge>
            }
            detail={
              <>
                {tutoringSale(tutoring.data?.items.get(item.orderId))}
                {materialSale(materials.data?.items.get(item.orderId))}
                Paid {formatDateTime(item.settledAt)} ·{' '}
                {isZeroAmount(item.refundable)
                  ? 'Nothing left to refund'
                  : `${formatPrice(item.refundable, item.currency)} refundable`}{' '}
                · Order <code>{item.orderId}</code>
              </>
            }
            actions={
              canAct && !isZeroAmount(item.refundable) ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setRefunding(item.orderId)}
                >
                  Refund
                </Button>
              ) : undefined
            }
          >
            {item.refunds.length ? (
              <RecordList label="Refunds" presentation="plain">
                {item.refunds.map((refund) => (
                  <RecordRow
                    key={refund.refundId}
                    title={`Refund ${formatPrice(refund.amount, item.currency)}`}
                    status={
                      <StatusBadge
                        tone={
                          refund.state === 'settled'
                            ? 'success'
                            : refund.state === 'pending'
                              ? 'attention'
                              : 'neutral'
                        }
                      >
                        {readable(refund.state)}
                      </StatusBadge>
                    }
                    actions={
                      canAct && pendingReconciliation(refund) ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={reconciliation.pending}
                          onClick={() =>
                            setConfirming({
                              orderId: item.orderId,
                              refundId: refund.refundId,
                            })
                          }
                        >
                          Reconcile refund
                        </Button>
                      ) : undefined
                    }
                  />
                ))}
              </RecordList>
            ) : undefined}
          </RecordRow>
        )}
      </FinanceList>
      <ActionDialog
        open={confirming !== undefined}
        title="Reconcile refund"
        description="Apply this settled refund to the invoice. When the purchase is fully refunded, the learner loses access to it."
        confirmLabel="Reconcile refund"
        pending={reconciliation.pending}
        onConfirm={reconcile}
        onClose={() => {
          if (!reconciliation.pending) setConfirming(undefined);
        }}
      />
      <Drawer
        title="Refund a purchase"
        {...(sale
          ? {
              description: `Paid ${formatPrice(sale.paid, sale.currency)} on ${formatDateTime(sale.settledAt)}. Up to ${formatPrice(sale.refundable, sale.currency)} can be refunded.`,
            }
          : {})}
        open={refunding !== undefined}
        onClose={() => setRefunding(undefined)}
      >
        {refunding ? (
          <OperationForm
            compact
            draftKey={refunding}
            fields={[
              {
                name: 'amount',
                label: 'Amount (optional)',
                description:
                  'Leave blank to refund everything still refundable.',
                validate: (value) =>
                  !formText(value).trim() ||
                  /^[0-9]{1,12}(\.[0-9]{1,2})?$/.test(formText(value).trim())
                    ? undefined
                    : 'Enter an amount such as 25 or 25.50.',
              },
            ]}
            submitLabel="Request refund"
            submitTone="danger"
            successLabel="Refund requested. It completes when the payment provider confirms it."
            refresh={[refreshSales]}
            onSubmit={async (values) => {
              const amount = formText(values['amount']).trim();
              return unwrap(
                await client.POST('/api/v1/purchases/{orderId}/refunds', {
                  headers,
                  params: { path: { orderId: refunding } },
                  body: {
                    ...(amount ? { amount } : {}),
                    idempotencyKey: values.idempotencyKey,
                  },
                }),
              );
            }}
          />
        ) : null}
      </Drawer>
    </Panel>
  );
}

/** Chargebacks and inquiries raised with the payment provider. */
export function DisputesPanel({ organizationId }: { organizationId: string }) {
  const { disputes } = useOnlineSales(organizationId, true, ['disputes']);
  return (
    <Panel
      title="Disputes"
      description="Respond with evidence in the payment provider's dashboard before the due date. A dispute does not end the learner's access; a lost dispute is reconciled like a refund."
    >
      <FinanceList
        label="Disputes"
        query={disputes}
        empty={{
          title: 'No disputes',
          description: 'Payment disputes on online sales appear here.',
        }}
      >
        {(item) => {
          const state = disputeStates[item.state] ?? {
            label: readable(item.state),
            tone: 'neutral' as const,
          };
          return (
            <RecordRow
              key={item.disputeId}
              title={formatPrice(item.amount, item.currency)}
              status={
                <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
              }
              detail={
                <>
                  {readable(item.reason)} · Opened{' '}
                  {formatDateTime(item.openedAt)}
                  {item.evidenceDueBy && !item.closedAt
                    ? ` · Evidence due ${formatDateTime(item.evidenceDueBy)}`
                    : null}
                  {item.closedAt
                    ? ` · Closed ${formatDateTime(item.closedAt)}`
                    : null}{' '}
                  · Order <code>{item.orderId}</code> · Payment{' '}
                  <code>{item.paymentReference}</code>
                </>
              }
            />
          );
        }}
      </FinanceList>
    </Panel>
  );
}

/** The payout account, and what Becomuna has paid the organization. */
export function PayoutsPanel({
  organizationId,
  canAct,
}: {
  organizationId: string;
  canAct: boolean;
}) {
  const { account, payouts, supplierPayouts } = useOnlineSales(
    organizationId,
    true,
    ['account', 'payouts', 'supplierPayouts'],
  );
  const current = account.data?.account;
  return (
    <Panel
      title="Payouts"
      description="Becomuna collects each online sale and pays your share, less the platform fee, after a holding period. Refunds made after a payout are taken back from it."
    >
      <QueryState
        loading={account.loading ? 'Loading payout account.' : undefined}
        error={
          account.error == null
            ? undefined
            : requestErrorMessage(
                account.error,
                'The payout account could not be loaded.',
              )
        }
        onRetry={() => void account.refetch().catch(() => undefined)}
      >
        {account.data && !account.data.available ? (
          <Notice tone="info">Online payouts are not available yet.</Notice>
        ) : (
          <Stack>
            {current ? (
              <RecordList label="Payout account" presentation="plain">
                <RecordRow
                  title="Payout account"
                  status={
                    <StatusBadge
                      tone={
                        current.state === 'active' ? 'success' : 'attention'
                      }
                    >
                      {accountStates[current.state] ?? readable(current.state)}
                    </StatusBadge>
                  }
                  detail={`Platform fee ${(current.feeBasisPoints / 100).toFixed(2)}% · Checked ${formatDateTime(current.updatedAt)}`}
                />
              </RecordList>
            ) : (
              <p>No payout account yet. Sales are held until one is active.</p>
            )}
            {canAct && current?.state !== 'active' ? (
              <PayoutSetupButton
                organizationId={organizationId}
                started={Boolean(current)}
              />
            ) : null}
          </Stack>
        )}
      </QueryState>
      <FinanceList
        label="Payouts"
        query={payouts}
        empty={{
          title: 'No payouts yet',
          description: 'Each paid sale appears here once your share is sent.',
        }}
      >
        {(item) => (
          <RecordRow
            key={item.transferId}
            title={formatPrice(item.net, item.currency)}
            detail={
              <>
                Sale {formatPrice(item.gross, item.currency)} · Fee{' '}
                {formatPrice(item.fee, item.currency)}
                {Number(item.supplierShare) > 0
                  ? ` · Curriculum supplier ${formatPrice(item.supplierShare, item.currency)}`
                  : null}
                {Number(item.reversed) > 0
                  ? ` · Taken back for refunds ${formatPrice(item.reversed, item.currency)}`
                  : null}{' '}
                · {formatDateTime(item.createdAt)} · Order{' '}
                <code>{item.orderId}</code>
              </>
            }
          />
        )}
      </FinanceList>
      <FinanceList
        label="Supplier payouts"
        query={supplierPayouts}
        empty={{
          title: 'No supplier payouts yet',
          description:
            'Your share of sales a distributor makes of your curriculum appears here once it is sent.',
        }}
      >
        {(item) => (
          <RecordRow
            key={item.transferId}
            title={`${formatPrice(item.amount, item.currency)} · ${item.title}`}
            detail={
              <>
                {Number(item.reversed) > 0
                  ? `Taken back for refunds ${formatPrice(item.reversed, item.currency)} · `
                  : null}
                {formatDateTime(item.createdAt)} · Order{' '}
                <code>{item.orderId}</code>
              </>
            }
          />
        )}
      </FinanceList>
    </Panel>
  );
}

/** Opens the payment provider's payout setup, which returns to this view. */
export function PayoutSetupButton({
  organizationId,
  started,
}: {
  organizationId: string;
  started: boolean;
}) {
  const { client } = useScopedSdk();
  const onboarding = useSdkMutation<string>();
  const open = () =>
    void onboarding.execute(
      async () => {
        const link = unwrap(
          await client.POST(
            '/api/v1/organizations/{organizationId}/payout-account/onboarding',
            {
              headers: { 'x-becomuna-organization': organizationId },
              params: { path: { organizationId } },
            },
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
  return (
    <>
      {onboarding.error == null ? null : (
        <Notice tone="danger" announcement="assertive">
          {requestErrorMessage(
            onboarding.error,
            'Payout setup could not be opened.',
          )}
        </Notice>
      )}
      <div>
        <Button
          type="button"
          variant="secondary"
          loading={onboarding.pending}
          disabled={onboarding.pending}
          onClick={open}
        >
          {started ? 'Continue payout setup' : 'Set up payouts'}
        </Button>
      </div>
    </>
  );
}
