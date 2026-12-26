import { institutionalPurchaseFacts } from '../lib/institutional-purchase-receipt.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import {
  InstitutionalPurchasingPage as BrentwoodInstitutionalPurchasingPage,
  type ContentLicenseDraft,
  type InstitutionalPurchaseDraft,
} from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { CurriculumMarketplaceDirectory } from '../components/curriculum-marketplace-directory.js';
import {
  CurriculumLicensingSection,
  CurriculumPayablesSection,
} from '../components/curriculum-licensing-section.js';
import { CurriculumPurchasesPanel } from '../components/curriculum-purchases-panel.js';
import { formErrors, requiredError } from '../lib/administration-form.js';
import { apiHeaders, unwrap } from '../lib/api.js';
import { useCommandForm } from '../lib/command-form.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { recordPath } from '../lib/record-routes.js';

function dateTime(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new Error('Enter a valid date and time.');
  }
  return date.toISOString();
}

export function InstitutionalPurchasingPage() {
  const { organizationId = '' } = useParams();
  const { session, scopeKey } = useSession();
  if (
    !session?.workspace.capabilities.includes('write_finance') ||
    session.workspace.organizationId !== organizationId
  ) {
    return (
      <BrentwoodInstitutionalPurchasingPage
        presentation="commands"
        frameId="main-content"
        unavailable
      />
    );
  }
  return (
    <PurchasingWorkspace
      key={`${scopeKey}:${organizationId}`}
      organizationId={organizationId}
    />
  );
}

function PurchasingWorkspace({ organizationId }: { organizationId: string }) {
  const { client, context, scopeKey, session } = useScopedSdk();
  const headers = apiHeaders(context);
  const [cursor, setCursor] = useState<string>();
  const deployments = useSdkQuery(
    `${scopeKey}:purchasing:${cursor || 'first'}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/deployments', {
          headers,
          signal,
          params: {
            query: { limit: 50, ...(cursor ? { cursor } : {}) },
          },
        }),
      ),
  );
  const options = (deployments.data?.items || []).map((item) => ({
    label: item.name + ' (' + item.state + ')',
    value: item.id,
  }));
  const purchase = useCommandForm<InstitutionalPurchaseDraft>({
    initial: { deploymentId: '', priceId: '', quantity: '1', confirmed: false },
    // A new page of deployments starts a new purchase draft.
    draftKey: cursor || 'first',
    accepted:
      'Purchase request accepted. Payment and fulfillment are separate.',
    validate: (draft) =>
      formErrors<InstitutionalPurchaseDraft>({
        deploymentId: requiredError(draft.deploymentId),
        priceId: requiredError(draft.priceId),
        quantity: requiredError(draft.quantity),
        confirmed: undefined,
      }),
    submit: async (draft, idempotencyKey) => {
      if (!draft.confirmed) {
        throw new Error('Confirm purchase terms first.');
      }
      if (!options.some((item) => item.value === draft.deploymentId)) {
        throw new Error('Select an authorized deployment.');
      }
      const quantity = Number(draft.quantity);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000) {
        throw new Error('Quantity must be a whole number from 1 to 10000.');
      }
      return unwrap(
        await client.POST('/api/v1/institutional-purchases', {
          headers,
          body: {
            organizationId,
            deploymentId: draft.deploymentId,
            priceId: draft.priceId.trim(),
            quantity,
            idempotencyKey,
          },
        }),
      );
    },
    receipt: (order) =>
      institutionalPurchaseFacts(
        order as Parameters<typeof institutionalPurchaseFacts>[0],
      ),
  });
  const license = useCommandForm<ContentLicenseDraft>({
    initial: {
      courseVersionId: '',
      validFrom: '',
      validTo: '',
      confirmed: false,
    },
    validate: (draft) =>
      formErrors<ContentLicenseDraft>({
        courseVersionId: requiredError(draft.courseVersionId),
        validFrom: requiredError(draft.validFrom),
        validTo: undefined,
        confirmed: undefined,
      }),
    submit: async (draft, idempotencyKey) => {
      if (!draft.confirmed) {
        throw new Error('Confirm license terms first.');
      }
      const validFrom = dateTime(draft.validFrom);
      const validTo = draft.validTo ? dateTime(draft.validTo) : null;
      if (validTo && validTo <= validFrom) {
        throw new Error('The end date must follow the start date.');
      }
      return unwrap(
        await client.POST('/api/v1/content-licenses', {
          headers,
          body: {
            courseVersionId: draft.courseVersionId.trim(),
            licenseeId: organizationId,
            validFrom,
            validTo,
            idempotencyKey,
          },
        }),
      );
    },
  });

  return (
    <BrentwoodInstitutionalPurchasingPage
      presentation="commands"
      frameId="main-content"
      navigation={[
        {
          href: recordPath({
            kind: 'organization',
            organizationId: organizationId,
          }),
          label: 'Organization overview',
        },
        ...(session?.workspace.capabilities.includes('read_finance')
          ? [
              {
                href: `/organizations/${organizationId}/billing`,
                label: 'Billing',
              },
              {
                href: `/organizations/${organizationId}/online-sales`,
                label: 'Online sales',
              },
            ]
          : []),
      ]}
      marketplace={
        <>
          <CurriculumMarketplaceDirectory organizationId={organizationId} />
          <CurriculumLicensingSection organizationId={organizationId} />
        </>
      }
      purchases={
        <>
          <CurriculumPurchasesPanel organizationId={organizationId} />
          <CurriculumPayablesSection organizationId={organizationId} />
        </>
      }
      deployments={queryView(deployments, 'Loading deployments.')}
      onRetryDeployments={() => void deployments.refetch()}
      canGoToFirstPage={Boolean(cursor) && !deployments.loading}
      canGoToNextPage={
        Boolean(deployments.data?.nextCursor) && !deployments.loading
      }
      onFirstPage={() => setCursor(undefined)}
      onNextPage={() => setCursor(deployments.data?.nextCursor || undefined)}
      purchase={{ ...purchase, deploymentOptions: options }}
      license={license}
    />
  );
}
