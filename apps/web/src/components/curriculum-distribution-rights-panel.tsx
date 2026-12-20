import { Notice, Panel, RecordFacts, Stack } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import {
  optionalFutureInstant,
  organizationLabel,
} from '../lib/curriculum-distribution-input.js';
import { formatDateTime } from '../lib/format.js';
import { formText } from '../lib/operation-draft.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm } from './operation-form.js';

type Grant = {
  grantId: string;
  assetId: string;
  granteeId: string;
  validTo: string | null;
  revokedAt: string | null;
};

function GrantFacts({
  grant,
  names,
}: {
  grant: Grant;
  names: ReadonlyMap<string, string>;
}) {
  return (
    <RecordFacts
      items={[
        {
          label: 'Distributor',
          value: organizationLabel(grant.granteeId, names),
        },
        { label: 'Grant ID', value: <code>{grant.grantId}</code> },
        { label: 'Asset ID', value: <code>{grant.assetId}</code> },
        {
          label: 'Valid until',
          value: formatDateTime(grant.validTo, { empty: 'No fixed end' }),
        },
        ...(grant.revokedAt
          ? [{ label: 'Revoked', value: formatDateTime(grant.revokedAt) }]
          : []),
      ]}
    />
  );
}

/** A supplier lets a distributor deliver one of its curriculum files to the
 * organizations that license the curriculum, and can revoke that right. */
export function CurriculumDistributionRightsPanel({
  organizationId,
  partners,
  names,
}: {
  organizationId: string;
  partners: readonly { organizationId: string }[];
  names: ReadonlyMap<string, string>;
}) {
  const { client } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const distributors = [
    ...new Set(partners.map((partner) => partner.organizationId)),
  ].map((id) => ({ value: id, label: organizationLabel(id, names) }));
  return (
    <Panel
      title="Distribution rights"
      description="Let a distributor deliver a curriculum file your organization owns and holds instructional rights to. Revoking a right stops new deliveries; licenses already issued keep their own terms."
    >
      <Stack>
        <Notice>
          Granted rights are not listed here yet. Keep the grant ID shown after
          granting to revoke the right later.
        </Notice>
        <OperationForm<string, Grant>
          compact
          draftKey={`distribution-right:${organizationId}`}
          fields={[
            {
              name: 'distributorId',
              label: 'Distributor',
              type: 'select',
              required: true,
              options: distributors,
            },
            {
              name: 'assetId',
              label: 'Curriculum file asset ID',
              required: true,
              description: 'From the file’s upload in Curriculum Studio.',
            },
            {
              name: 'validTo',
              label: 'Ends (optional)',
              type: 'datetime-local',
            },
          ]}
          submitLabel="Grant distribution right"
          successLabel="Distribution right granted."
          renderResult={(grant) => <GrantFacts grant={grant} names={names} />}
          onSubmit={async (values) =>
            unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/curriculum-distribution-rights',
                {
                  headers,
                  params: { path: { organizationId } },
                  body: {
                    distributorId: formText(values['distributorId']),
                    assetId: formText(values['assetId']).trim(),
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
        <OperationForm<string, Grant>
          compact
          draftKey={`distribution-right-revocation:${organizationId}`}
          fields={[{ name: 'grantId', label: 'Grant ID', required: true }]}
          submitLabel="Revoke distribution right"
          submitTone="danger"
          successLabel="Distribution right revoked."
          renderResult={(grant) => <GrantFacts grant={grant} names={names} />}
          onSubmit={async (values) =>
            unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/curriculum-distribution-rights/{grantId}/revocation',
                {
                  headers,
                  params: {
                    path: {
                      organizationId,
                      grantId: formText(values['grantId']).trim(),
                    },
                  },
                },
              ),
            )
          }
        />
      </Stack>
    </Panel>
  );
}
