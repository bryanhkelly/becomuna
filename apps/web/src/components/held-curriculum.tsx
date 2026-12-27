import {
  Button,
  Drawer,
  Panel,
  RecordFacts,
  RecordList,
  RecordRow,
  Select,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { useHeldLicenses } from '../lib/curriculum-distribution-queries.js';
import { formatDateTime } from '../lib/format.js';
import { institutionalPurchaseFacts } from '../lib/institutional-purchase-receipt.js';
import { formatPrice } from '../lib/learner-purchase.js';
import { formText } from '../lib/operation-draft.js';
import type { marketplaceAccess } from '../lib/publisher-hub.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { CollectionState } from './collection-state.js';
import { CurriculumPurchasesPanel } from './curriculum-purchases-panel.js';
import { OperationForm } from './operation-form.js';

/** What the organization already has: licenses it holds and orders it made. */
export function HeldCurriculum({
  organizationId,
  access,
}: {
  organizationId: string;
  access: ReturnType<typeof marketplaceAccess>;
}) {
  const licenses = useHeldLicenses(organizationId);
  const [drawer, setDrawer] = useState<'program' | 'license' | null>(null);
  const items = licenses.data?.items ?? [];
  return (
    <Stack>
      <Panel
        title="Licensed curriculum"
        description="Curriculum your organization licensed from the marketplace, and until when."
        {...(access.writeFinance
          ? {
              actions: (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDrawer('license')}
                >
                  Record a license
                </Button>
              ),
            }
          : {})}
      >
        <CollectionState
          query={licenses}
          itemCount={items.length}
          loadingLabel="Loading licenses."
          emptyLabel="No licensed curriculum"
          emptyDescription="A license appears here once a purchase is paid and the seller issues it."
          incompleteLabel="More licenses exist than are shown."
        >
          <RecordList label="Licensed curriculum" presentation="plain">
            {items.map((item) => (
              <RecordRow
                key={item.licenseId}
                title={`${item.title} · version ${item.revision}`}
                status={
                  <StatusBadge
                    tone={item.licenseEffective ? 'success' : 'attention'}
                  >
                    {item.licenseEffective ? 'License active' : 'Not in effect'}
                  </StatusBadge>
                }
                detail={`From ${item.supplierName} · ${formatDateTime(item.validFrom, { empty: 'No start date' })} to ${formatDateTime(item.validTo, { empty: 'no fixed end' })}`}
              />
            ))}
          </RecordList>
        </CollectionState>
      </Panel>
      {access.readFinance ? (
        <CurriculumPurchasesPanel
          organizationId={organizationId}
          side="buyer"
          canAct={access.writeFinance}
          {...(access.writeFinance
            ? {
                actions: (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setDrawer('program')}
                  >
                    Buy program places
                  </Button>
                ),
              }
            : {})}
        />
      ) : null}
      <Drawer
        title="Buy program places"
        description="Orders places in a program for your organization. Payment and fulfillment are separate steps."
        open={drawer === 'program'}
        onClose={() => setDrawer(null)}
      >
        <ProgramPlacesForm organizationId={organizationId} />
      </Drawer>
      <Drawer
        title="Record a license"
        description="For curriculum licensed outside the marketplace. Marketplace curriculum is licensed by its purchase, and only those licenses are listed."
        open={drawer === 'license'}
        onClose={() => setDrawer(null)}
      >
        <DirectLicenseForm organizationId={organizationId} />
      </Drawer>
    </Stack>
  );
}

/** The current prices of the chosen program. */
function PriceSelect({
  id,
  value,
  onChange,
  disabled,
  deploymentId,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  deploymentId: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const prices = useSdkQuery(
    `${scopeKey}:place-prices:${deploymentId}`,
    async (signal) =>
      deploymentId
        ? unwrap(
            await client.GET('/api/v1/deployments/{deploymentId}/prices', {
              headers,
              signal,
              params: { path: { deploymentId } },
            }),
          ).items
        : [],
  );
  const items = prices.data ?? [];
  const placeholder = !deploymentId
    ? 'Choose a program first'
    : prices.loading
      ? 'Loading prices'
      : prices.error
        ? 'Prices could not be loaded'
        : items.length
          ? 'Select a price'
          : 'This program has no current price';
  return (
    <Select
      {...(id ? { id } : {})}
      required
      value={value}
      disabled={disabled || !items.length}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{placeholder}</option>
      {items.map((price) => (
        <option key={price.priceId} value={price.priceId}>
          {formatPrice(price.amount, price.currency)}
        </option>
      ))}
    </Select>
  );
}

function ProgramPlacesForm({ organizationId }: { organizationId: string }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const programs = useSdkQuery(`${scopeKey}:place-programs`, async (signal) =>
    iterateCollection(
      async (cursor) =>
        unwrap(
          await client.GET('/api/v1/deployments', {
            headers,
            signal,
            params: { query: { limit: 99, ...(cursor ? { cursor } : {}) } },
          }),
        ),
      { maxPages: 10, signal },
    ),
  );
  const active = (programs.data?.items ?? []).filter(
    (item) => item.state === 'active',
  );
  return (
    <CollectionState
      query={programs}
      itemCount={active.length}
      loadingLabel="Loading programs."
      emptyLabel="No programs to buy"
      emptyDescription="Programs running for your organization appear here."
      incompleteLabel="More programs may exist."
    >
      <OperationForm
        compact
        draftKey={organizationId}
        fields={[
          {
            name: 'deploymentId',
            label: 'Program',
            type: 'select',
            required: true,
            options: active.map((item) => ({
              value: item.id,
              label: item.name,
            })),
          },
          {
            name: 'priceId',
            label: 'Price per place',
            required: true,
            resetOn: ['deploymentId'],
            renderControl: ({ id, value, onChange, disabled, values }) => (
              <PriceSelect
                id={id}
                value={formText(value)}
                onChange={onChange}
                disabled={disabled}
                deploymentId={formText(values['deploymentId'])}
              />
            ),
          },
          {
            name: 'quantity',
            label: 'Places',
            type: 'number',
            required: true,
            initialValue: 1,
            validate: (value) => {
              const places = Number(value);
              return Number.isInteger(places) && places >= 1 && places <= 10000
                ? undefined
                : 'Enter a whole number from 1 to 10000.';
            },
          },
          {
            name: 'confirmed',
            label: 'My organization agrees to buy these places at this price',
            type: 'checkbox',
            required: true,
          },
        ]}
        submitLabel="Submit purchase"
        successLabel="Purchase request accepted. Payment and fulfillment are separate."
        renderResult={(
          order: Parameters<typeof institutionalPurchaseFacts>[0],
        ) => <RecordFacts items={institutionalPurchaseFacts(order)} />}
        onSubmit={async (values) => {
          if (values['confirmed'] !== true)
            throw new Error('Confirm the purchase first.');
          return unwrap(
            await client.POST('/api/v1/institutional-purchases', {
              headers,
              body: {
                organizationId,
                deploymentId: formText(values['deploymentId']),
                priceId: formText(values['priceId']),
                quantity: Number(values['quantity']),
                idempotencyKey: values.idempotencyKey,
              },
            }),
          );
        }}
      />
    </CollectionState>
  );
}

function DirectLicenseForm({ organizationId }: { organizationId: string }) {
  const { client, headers } = useScopedSdk();
  return (
    <OperationForm
      compact
      draftKey={organizationId}
      fields={[
        {
          name: 'courseVersionId',
          label: 'Curriculum reference',
          required: true,
          description: 'The publisher gives you this with the license.',
        },
        {
          name: 'validFrom',
          label: 'Starts',
          type: 'datetime-local',
          required: true,
        },
        {
          name: 'validTo',
          label: 'Ends (optional)',
          type: 'datetime-local',
          validate: (value, values) =>
            formText(value) &&
            formText(values['validFrom']) &&
            new Date(formText(value)) <= new Date(formText(values['validFrom']))
              ? 'The end must follow the start.'
              : undefined,
        },
        {
          name: 'confirmed',
          label: 'My organization holds this license',
          type: 'checkbox',
          required: true,
        },
      ]}
      submitLabel="Record license"
      successLabel="License recorded."
      onSubmit={async (values) => {
        if (values['confirmed'] !== true)
          throw new Error('Confirm the license first.');
        const end = formText(values['validTo']);
        return unwrap(
          await client.POST('/api/v1/content-licenses', {
            headers,
            body: {
              courseVersionId: formText(values['courseVersionId']).trim(),
              licenseeId: organizationId,
              validFrom: new Date(formText(values['validFrom'])).toISOString(),
              validTo: end ? new Date(end).toISOString() : null,
              idempotencyKey: values.idempotencyKey,
            },
          }),
        );
      }}
    />
  );
}
