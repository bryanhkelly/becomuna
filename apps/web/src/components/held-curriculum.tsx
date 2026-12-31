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
import { codeLabel, formatDateTime } from '../lib/format.js';
import { useRecordChoices } from '../lib/record-choice-queries.js';
import { institutionalPurchaseFacts } from '../lib/institutional-purchase-receipt.js';
import { formatPrice } from '../lib/learner-purchase.js';
import { formText } from '../lib/operation-draft.js';
import type { MarketplaceAccess } from '../lib/publisher-hub.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { CollectionState } from './collection-state.js';
import {
  CurriculumVersionStepDrawer,
  type CurriculumStepTarget,
} from './curriculum-version-actions.js';
import { CurriculumPurchasesPanel } from './curriculum-purchases-panel.js';
import { OperationForm } from './operation-form.js';
import { localDateTimeInstant } from '../lib/personal-calendar.js';

/** What the organization already has: licenses it holds and orders it made. */
export function HeldCurriculum({
  organizationId,
  access,
}: {
  organizationId: string;
  access: MarketplaceAccess;
}) {
  const licenses = useHeldLicenses(organizationId);
  const recorded = useRecordChoices(
    organizationId,
    'direct_license',
    access.writeFinance,
  );
  const direct = recorded.data?.items ?? [];
  const [drawer, setDrawer] = useState<'program' | 'license' | null>(null);
  const items = licenses.data?.items ?? [];
  const [chosen, setChosen] = useState<CurriculumStepTarget | null>(null);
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
          emptyDescription="A license appears here once the seller issues it."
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
                detail={`From ${item.supplierName} · ${formatDateTime(item.validFrom, { empty: 'No start date' })} ${item.validTo ? `to ${formatDateTime(item.validTo)}` : 'with no end date'}`}
                {...(item.licenseEffective
                  ? {
                      actions: (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`Use ${item.title} in a class`}
                          onClick={() =>
                            setChosen({
                              step: { kind: 'adopt' },
                              courseVersionId: item.courseVersionId,
                              revision: item.revision,
                            })
                          }
                        >
                          Use in a class
                        </Button>
                      ),
                    }
                  : {})}
              />
            ))}
          </RecordList>
        </CollectionState>
      </Panel>
      {direct.length ? (
        <Panel
          title="Licenses recorded by hand"
          description="Curriculum your organization licensed outside the marketplace."
        >
          <RecordList label="Licenses recorded by hand" presentation="plain">
            {direct.map((item) => (
              <RecordRow
                key={item.id}
                title={item.label}
                detail={`${item.detail ?? ''} · ends ${formatDateTime(item.occursAt, { empty: 'on no fixed date' })}`}
                status={
                  <StatusBadge
                    tone={item.state === 'active' ? 'success' : 'neutral'}
                  >
                    {codeLabel(item.state ?? '')}
                  </StatusBadge>
                }
              />
            ))}
          </RecordList>
        </Panel>
      ) : null}
      {access.purchases ? (
        <CurriculumPurchasesPanel
          organizationId={organizationId}
          side="buyer"
          canReadPayments={access.readFinance}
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
      <CurriculumVersionStepDrawer
        target={chosen}
        onClose={() => setChosen(null)}
        refresh={[]}
      />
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
        description="For curriculum licensed outside the marketplace. Marketplace curriculum is licensed by its purchase."
        open={drawer === 'license'}
        onClose={() => setDrawer(null)}
      >
        <DirectLicenseForm
          organizationId={organizationId}
          onRecorded={recorded.refetch}
        />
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

function DirectLicenseForm({
  organizationId,
  onRecorded,
}: {
  organizationId: string;
  onRecorded: () => Promise<void>;
}) {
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
            formText(value) <= formText(values['validFrom'])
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
      refresh={[onRecorded]}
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
              validFrom: localDateTimeInstant(formText(values['validFrom'])),
              validTo: end ? localDateTimeInstant(end) : null,
              idempotencyKey: values.idempotencyKey,
            },
          }),
        );
      }}
    />
  );
}
