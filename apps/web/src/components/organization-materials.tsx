import {
  ActionDialog,
  Button,
  DirectoryTable,
  DocumentUploadField,
  Drawer,
  Notice,
  Panel,
  StatusBadge,
  type DocumentUploadProgress,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { apiHeaders, putToStorage, unwrap } from '../lib/api.js';
import { uploadDocument, uploadFailed } from '../lib/document-upload.js';
import {
  checkoutCurrencies,
  formatPrice,
  priceAmountInput,
} from '../lib/learner-purchase.js';
import {
  useOrganizationMaterials,
  type OrganizationMaterial,
} from '../lib/materials.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { CollectionState } from './collection-state.js';
import { MutationNotice } from './mutation-notice.js';
import { formText, OperationForm } from './operation-form.js';

const maximumBytes = 104857600;

function SellMaterial({
  organizationId,
  refresh,
}: {
  organizationId: string;
  refresh: () => Promise<void>;
}) {
  const { client, context, operationId } = useScopedSdk();
  const [progress, setProgress] = useState<DocumentUploadProgress>({
    kind: 'idle',
  });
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
          description: 'What it is, and who it is for.',
          type: 'textarea',
          required: true,
        },
        {
          name: 'file',
          label: 'What people download',
          validate: (value) =>
            !(value instanceof File)
              ? 'Choose the file people will download.'
              : value.size < 1 || value.size > maximumBytes || !value.type
                ? 'Choose a file of a common type, up to 100 MB.'
                : undefined,
          renderControl: ({ value, onChange, disabled }) => (
            <DocumentUploadField
              label="File"
              file={value instanceof File ? value : null}
              disabled={disabled}
              progress={progress}
              fileDescription="Up to 100 MB. It is checked for malware before it goes on sale."
              onFileChange={(file) => {
                setProgress({ kind: 'idle' });
                onChange(file ?? '');
              }}
            />
          ),
        },
        {
          name: 'amount',
          label: 'Price',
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
      onSubmit={async (values) => {
        const file = values['file'];
        if (!(file instanceof File)) throw new Error('Choose a file.');
        const headers = apiHeaders(context);
        try {
          const uploaded = await uploadDocument(client, headers, {
            operationId,
            file,
            idempotencyKey: `material:${values.idempotencyKey}`,
            purpose: {},
            scans: true,
            transfer: putToStorage,
            onProgress: setProgress,
          });
          if (!uploaded.assetId)
            throw new Error('The file could not be checked.');
          return unwrap(
            await client.POST(
              '/api/v1/organizations/{organizationId}/materials',
              {
                headers,
                params: { path: { organizationId } },
                body: {
                  operationId,
                  assetId: uploaded.assetId,
                  title: formText(values['title']).trim(),
                  description: formText(values['description']).trim(),
                  fileName: file.name,
                  amount: priceAmountInput(formText(values['amount'])),
                  currency: formText(values['currency']),
                  idempotencyKey: values.idempotencyKey,
                },
              },
            ),
          );
        } catch (error) {
          setProgress(uploadFailed(error));
          throw error;
        }
      }}
    />
  );
}

/** Files the organization sells to its learners and families in Discover. */
export function OrganizationMaterials({
  organizationId,
  canSell,
}: {
  organizationId: string;
  canSell: boolean;
}) {
  const { client } = useScopedSdk();
  const materials = useOrganizationMaterials(organizationId);
  const [selling, setSelling] = useState(false);
  const [stopping, setStopping] = useState<OrganizationMaterial>();
  const withdrawal = useSdkMutation<unknown>();
  const items = materials.data?.items ?? [];
  const stop = () => {
    if (!stopping) return;
    void withdrawal.execute(
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/organizations/{organizationId}/materials/{materialId}/withdrawal',
            {
              headers: { 'x-becomuna-organization': organizationId },
              params: {
                path: { organizationId, materialId: stopping.materialId },
              },
            },
          ),
        ),
      {
        intent: `withdraw:${stopping.materialId}`,
        refresh: [materials.refetch],
        onAccepted: () => setStopping(undefined),
      },
    );
  };
  return (
    <Panel
      title="Materials for families"
      description="Files your learners and families buy and download in Discover."
      {...(canSell
        ? {
            actions: (
              <Button type="button" onClick={() => setSelling(true)}>
                Sell a material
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
        query={materials}
        itemCount={items.length}
        loadingLabel="Loading materials."
        emptyLabel="No materials for sale"
        emptyDescription="Practice packs, guides and other files you sell appear here."
        incompleteLabel="Some materials may be missing."
      >
        <DirectoryTable
          label="Materials for families"
          caption={
            items.length === 1 ? '1 material' : `${items.length} materials`
          }
          rows={items}
          rowKey={(row) => row.materialId}
          rowLabel={(row) => row.title}
          columns={[
            {
              id: 'title',
              title: 'Material',
              render: (row) => row.title,
            },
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
                    allowed: (row: OrganizationMaterial) => !row.withdrawnAt,
                    onClick: setStopping,
                  },
                ],
              }
            : {})}
        />
      </CollectionState>
      <Drawer
        title="Sell a material"
        description="Your learners and their guardians see it in Discover. Payouts are set up in Sales and payouts."
        open={selling}
        onClose={() => setSelling(false)}
      >
        <SellMaterial
          organizationId={organizationId}
          refresh={materials.refetch}
        />
      </Drawer>
      <ActionDialog
        open={stopping !== undefined}
        title="Stop selling"
        description={`${stopping?.title ?? 'It'} leaves Discover. People who already have it can still download it.`}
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
