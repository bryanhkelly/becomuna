import { unwrap } from '../lib/api.js';
import {
  optionalFutureInstant,
  organizationLabel,
  shareBasisPoints,
} from '../lib/curriculum-distribution-input.js';
import { formText } from '../lib/operation-draft.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm } from './operation-form.js';

/** A supplier proposes the share of each paid sale a distributor owes it,
 * on an accepted relationship between the two organizations. */
export function CurriculumRevenueShareProposal({
  organizationId,
  names,
  partners,
  onProposed,
}: {
  organizationId: string;
  names: ReadonlyMap<string, string>;
  partners: readonly { relationshipId: string; organizationId: string }[];
  onProposed: () => Promise<void>;
}) {
  const { client } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  return (
    <OperationForm
      compact
      draftKey={`revenue-share:${organizationId}`}
      fields={[
        {
          name: 'relationshipId',
          label: 'Distributor',
          type: 'select',
          required: true,
          description:
            'Organizations your organization has an accepted relationship with.',
          options: partners.map((partner) => ({
            value: partner.relationshipId,
            label: organizationLabel(partner.organizationId, names),
          })),
        },
        {
          name: 'percent',
          label: 'Supplier share (%)',
          required: true,
          placeholder: '30',
        },
        {
          name: 'validTo',
          label: 'Ends (optional)',
          type: 'datetime-local',
        },
      ]}
      submitLabel="Propose revenue share"
      successLabel="Revenue share proposed. The distributor decides it on its Purchasing and licensing page."
      renderResult={() => null}
      refresh={[onProposed]}
      onSubmit={async (values) =>
        unwrap(
          await client.POST(
            '/api/v1/organizations/{organizationId}/curriculum-revenue-shares',
            {
              headers,
              params: { path: { organizationId } },
              body: {
                relationshipId: formText(values['relationshipId']),
                supplierShareBps: shareBasisPoints(formText(values['percent'])),
                validTo: optionalFutureInstant(
                  formText(values['validTo']),
                  'end time',
                ),
                idempotencyKey: values.idempotencyKey,
              },
            },
          ),
        )
      }
    />
  );
}
