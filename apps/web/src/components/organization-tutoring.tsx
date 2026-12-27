import {
  ActionDialog,
  Button,
  DirectoryTable,
  Drawer,
  Notice,
  Panel,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import {
  checkoutCurrencies,
  formatPrice,
  priceAmountInput,
} from '../lib/learner-purchase.js';
import {
  tutoringSize,
  useOrganizationTutoring,
  type OrganizationTutoring as Package,
} from '../lib/tutoring.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { CollectionState } from './collection-state.js';
import { MutationNotice } from './mutation-notice.js';
import { formText, OperationForm } from './operation-form.js';

const whole =
  (least: number, most: number, label: string) => (value: unknown) => {
    const number = Number(formText(value));
    return Number.isInteger(number) && number >= least && number <= most
      ? undefined
      : `Enter ${label} from ${least} to ${most}.`;
  };

function SellTutoring({
  organizationId,
  refresh,
}: {
  organizationId: string;
  refresh: () => Promise<void>;
}) {
  const { client, headers, operationId } = useScopedSdk();
  if (!operationId)
    return (
      <Notice tone="info">
        Choose which part of your organization sells it, in the workspace menu
        at the top of the page.
      </Notice>
    );
  return (
    <OperationForm
      compact
      draftKey={organizationId}
      fields={[
        { name: 'title', label: 'Name', required: true },
        {
          name: 'description',
          label: 'Description',
          description: 'What it covers, and who it is for.',
          type: 'textarea',
          required: true,
        },
        {
          name: 'sessionCount',
          label: 'Number of sessions',
          type: 'number',
          required: true,
          validate: whole(1, 100, 'a number of sessions'),
        },
        {
          name: 'sessionMinutes',
          label: 'Minutes in each session',
          type: 'number',
          required: true,
          initialValue: 45,
          validate: whole(15, 240, 'a length'),
        },
        {
          name: 'amount',
          label: 'Price for all sessions',
          description: 'Enter 0 to give it away.',
          required: true,
          validate: (value) => {
            try {
              priceAmountInput(formText(value));
              return undefined;
            } catch (error) {
              return error instanceof Error ? error.message : 'Enter a price.';
            }
          },
        },
        {
          name: 'currency',
          label: 'Currency',
          type: 'select',
          required: true,
          initialValue: 'USD',
          options: checkoutCurrencies.map((code) => ({
            value: code,
            label: code,
          })),
        },
      ]}
      submitLabel="Put on sale"
      successLabel="It is on sale in Discover."
      refresh={[refresh]}
      onSubmit={async (values) =>
        unwrap(
          await client.POST('/api/v1/organizations/{organizationId}/tutoring', {
            headers,
            params: { path: { organizationId } },
            body: {
              operationId,
              title: formText(values['title']).trim(),
              description: formText(values['description']).trim(),
              sessionCount: Number(formText(values['sessionCount'])),
              sessionMinutes: Number(formText(values['sessionMinutes'])),
              amount: priceAmountInput(formText(values['amount'])),
              currency: formText(values['currency']),
              idempotencyKey: values.idempotencyKey,
            },
          }),
        )
      }
    />
  );
}

/** Tutoring the organization sells to its learners and families in Discover. */
export function OrganizationTutoring({
  organizationId,
  canSell,
}: {
  organizationId: string;
  canSell: boolean;
}) {
  const { client } = useScopedSdk();
  const tutoring = useOrganizationTutoring(organizationId);
  const [selling, setSelling] = useState(false);
  const [stopping, setStopping] = useState<Package>();
  const withdrawal = useSdkMutation<unknown>();
  const items = tutoring.data?.items ?? [];
  const stop = () => {
    if (!stopping) return;
    void withdrawal.execute(
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/organizations/{organizationId}/tutoring/{packageId}/withdrawal',
            {
              headers: { 'x-becomuna-organization': organizationId },
              params: {
                path: { organizationId, packageId: stopping.packageId },
              },
            },
          ),
        ),
      {
        intent: `withdraw:${stopping.packageId}`,
        refresh: [tutoring.refetch],
        onAccepted: () => setStopping(undefined),
      },
    );
  };
  return (
    <Panel
      title="Tutoring for families"
      description="A set number of sessions your learners and families buy in Discover. Whoever enrolls learners then assigns the tutor and times."
      {...(canSell
        ? {
            actions: (
              <Button type="button" onClick={() => setSelling(true)}>
                Sell tutoring
              </Button>
            ),
          }
        : {})}
    >
      <MutationNotice
        error={withdrawal.error}
        refreshError={withdrawal.refreshError}
        accepted={withdrawal.accepted ? 'It is no longer on sale.' : undefined}
      />
      <CollectionState
        query={tutoring}
        itemCount={items.length}
        loadingLabel="Loading tutoring."
        emptyLabel="No tutoring for sale"
        emptyDescription="Tutoring you sell appears here."
        incompleteLabel="Some tutoring may be missing."
      >
        <DirectoryTable
          label="Tutoring for families"
          caption={
            items.length === 1 ? '1 package' : `${items.length} packages`
          }
          rows={items}
          rowKey={(row) => row.packageId}
          rowLabel={(row) => row.title}
          columns={[
            { id: 'title', title: 'Tutoring', render: (row) => row.title },
            { id: 'size', title: 'Sessions', render: tutoringSize },
            {
              id: 'price',
              title: 'Price',
              align: 'end',
              render: (row) =>
                row.amount && row.currency
                  ? formatPrice(row.amount, row.currency)
                  : 'No current price',
            },
            {
              id: 'sold',
              title: 'Sold',
              align: 'end',
              render: (row) => String(row.sold),
            },
            {
              id: 'status',
              title: 'Status',
              render: (row) => (
                <StatusBadge tone={row.withdrawnAt ? 'neutral' : 'success'}>
                  {row.withdrawnAt ? 'No longer sold' : 'On sale'}
                </StatusBadge>
              ),
            },
          ]}
          {...(canSell
            ? {
                rowActionsPresentation: 'menu' as const,
                rowActions: [
                  {
                    id: 'stop',
                    label: 'Stop selling',
                    allowed: (row: Package) => !row.withdrawnAt,
                    onClick: setStopping,
                  },
                ],
              }
            : {})}
        />
      </CollectionState>
      <Drawer
        title="Sell tutoring"
        description="Your learners and their guardians see it in Discover. Payouts are set up in Sales and payouts."
        open={selling}
        onClose={() => setSelling(false)}
      >
        <SellTutoring
          organizationId={organizationId}
          refresh={tutoring.refetch}
        />
      </Drawer>
      <ActionDialog
        open={stopping !== undefined}
        title="Stop selling"
        description={`${stopping?.title ?? 'It'} leaves Discover. Sessions people already bought are still given.`}
        confirmLabel="Stop selling"
        pending={withdrawal.pending}
        onConfirm={stop}
        onClose={() => {
          if (!withdrawal.pending) setStopping(undefined);
        }}
      />
    </Panel>
  );
}
