import { Combobox } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { type RevenueShare } from '../lib/curriculum-distribution.js';
import {
  attachableShares,
  formatShare,
  optionalFutureInstant,
  organizationLabel,
} from '../lib/curriculum-distribution-input.js';
import {
  useManagedListings,
  usePublishedCurriculum,
} from '../lib/curriculum-distribution-queries.js';
import { formatPrice, offeringPriceState } from '../lib/learner-purchase.js';
import { formText } from '../lib/operation-draft.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm } from './operation-form.js';

const pricesPath =
  '/api/v1/organizations/{organizationId}/offering-versions/{offeringVersionId}/prices' as const;

/** The current prices of the chosen wholesale offering version. */
function PriceSelector({
  id,
  value,
  onChange,
  disabled,
  organizationId,
  offeringVersionId,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  organizationId: string;
  offeringVersionId: string;
}) {
  const { client, scopeKey } = useScopedSdk();
  const prices = useSdkQuery(
    `${scopeKey}:offering-prices:${organizationId}:${offeringVersionId}`,
    async (signal) =>
      offeringVersionId
        ? unwrap(
            await client.GET(pricesPath, {
              headers: { 'x-becomuna-organization': organizationId },
              signal,
              params: {
                path: { organizationId, offeringVersionId },
                query: { limit: 99 },
              },
            }),
          )
        : { items: [], nextCursor: null },
  );
  const options = (prices.data?.items ?? [])
    .filter((price) => offeringPriceState(price) === 'current')
    .map((price) => ({
      value: price.priceId,
      label: formatPrice(price.amount, price.currency),
    }));
  return (
    <Combobox
      id={id}
      options={options}
      value={value}
      onValueChange={onChange}
      disabled={disabled || !offeringVersionId}
      placeholder={
        offeringVersionId
          ? 'Choose a current price'
          : 'Choose an offering first'
      }
      emptyMessage={
        prices.loading
          ? 'Loading...'
          : prices.error
            ? 'The price list could not be loaded.'
            : 'This offering has no current price.'
      }
    />
  );
}

/** A supplier proposes one wholesale curriculum product to a distributor. */
export function CurriculumListingProposal({
  organizationId,
  partners,
  names,
  shares,
}: {
  organizationId: string;
  partners: readonly { organizationId: string }[];
  names: ReadonlyMap<string, string>;
  shares: readonly RevenueShare[];
}) {
  const { client, scopeKey } = useScopedSdk();
  const listings = useManagedListings(organizationId);
  const headers = { 'x-becomuna-organization': organizationId };
  const offerings = useSdkQuery(
    `${scopeKey}:curriculum-offering-options:${organizationId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/offerings', {
          headers,
          signal,
          params: { query: { limit: 99 } },
        }),
      ).items,
  );
  const curriculum = usePublishedCurriculum(organizationId);
  const distributors = [
    ...new Set(partners.map((partner) => partner.organizationId)),
  ].map((id) => ({ value: id, label: organizationLabel(id, names) }));
  return (
    <OperationForm
      draftKey={`curriculum-listing:${organizationId}`}
      fields={[
        {
          name: 'distributorId',
          label: 'Distributor',
          type: 'select',
          required: true,
          description:
            'Organizations your organization has an accepted relationship with.',
          options: distributors,
        },
        {
          name: 'offeringVersionId',
          label: 'Wholesale offering',
          type: 'select',
          required: true,
          description:
            offerings.data?.length === 0
              ? 'No published offering is open to you. Someone who edits your programs can publish one.'
              : 'A published offering with exactly one curriculum, not running anywhere yet.',
          options: (offerings.data ?? [])
            .filter((item) => item.versionState === 'published')
            .map((item) => ({
              value: item.offeringVersionId,
              label: `${item.title} · revision ${item.revision}`,
            })),
        },
        {
          name: 'courseVersionId',
          label: 'Curriculum',
          type: 'select',
          required: true,
          description: 'The published curriculum the offering delivers.',
          options: (curriculum.data?.items ?? []).flatMap((course) =>
            course.publishedVersionId
              ? [
                  {
                    value: course.publishedVersionId,
                    label: `${course.title} · version ${course.publishedRevision}`,
                  },
                ]
              : [],
          ),
        },
        {
          name: 'priceId',
          label: 'Wholesale price',
          required: true,
          resetOn: ['offeringVersionId'],
          description:
            'Publish or retire prices on the program the offering belongs to.',
          renderControl: ({ id, value, onChange, disabled, values }) => (
            <PriceSelector
              id={id}
              value={formText(value)}
              onChange={onChange}
              disabled={disabled}
              organizationId={organizationId}
              offeringVersionId={formText(values['offeringVersionId'])}
            />
          ),
        },
        {
          name: 'revenueShareAgreementId',
          label: 'Supplier revenue share',
          resetOn: ['distributorId'],
          description:
            'Required for a paid listing: a share the distributor has accepted.',
          renderControl: ({ id, value, onChange, disabled, values }) => (
            <Combobox
              id={id}
              value={formText(value)}
              onValueChange={onChange}
              disabled={disabled || !formText(values['distributorId'])}
              options={attachableShares(
                shares,
                organizationId,
                formText(values['distributorId']),
              ).map((share) => ({
                value: share.agreementId,
                label: `${formatShare(share.supplierShareBps)} · revision ${share.revision}`,
              }))}
              placeholder="No revenue share (free listing)"
              emptyMessage="No accepted revenue share with this distributor."
            />
          ),
        },
        {
          name: 'licenseValidTo',
          label: 'Buyer licenses end (optional)',
          type: 'datetime-local',
        },
        {
          name: 'mandateValidTo',
          label: 'Listing ends (optional)',
          type: 'datetime-local',
          description: 'Buyer licenses must end by the time the listing ends.',
        },
      ]}
      submitLabel="Propose listing"
      successLabel="Listing proposed. The distributor accepts it in its Publisher hub."
      renderResult={() => null}
      refresh={[listings.refetch]}
      onSubmit={async (values) => {
        const share = formText(values['revenueShareAgreementId']);
        return unwrap(
          await client.POST(
            '/api/v1/organizations/{organizationId}/curriculum-listings',
            {
              headers,
              params: { path: { organizationId } },
              body: {
                distributorId: formText(values['distributorId']),
                courseVersionId: formText(values['courseVersionId']).trim(),
                offeringVersionId: formText(values['offeringVersionId']),
                priceId: formText(values['priceId']),
                licenseValidTo: optionalFutureInstant(
                  formText(values['licenseValidTo']),
                  'license end',
                ),
                mandateValidTo: optionalFutureInstant(
                  formText(values['mandateValidTo']),
                  'listing end',
                ),
                revenueShareAgreementId: share || null,
                idempotencyKey: values.idempotencyKey,
              },
            },
          ),
        );
      }}
    />
  );
}
