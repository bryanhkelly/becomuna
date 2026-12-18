import {
  FundingWorkspacePage as BrentwoodFundingWorkspacePage,
  type FundingApplicationDraft,
  type FundingAwardDraft,
  type FundingClaimDraft,
  type FundingDisbursementDraft,
  type FundingOpportunityDraft,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { formErrors, requiredError } from '../lib/administration-form.js';
import { apiHeaders, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { useCommandForm } from '../lib/command-form.js';
import { currencyCode, positiveDecimal } from '../lib/finance-input.js';
import { useSession } from '../lib/session.js';
import { recordPath } from '../lib/record-routes.js';

function confirmed(draft: { confirmed: boolean }) {
  if (!draft.confirmed) {
    throw new Error('Confirm authority and terms first.');
  }
}

export function FundingWorkspacePage() {
  const { organizationId = '' } = useParams();
  const { session, scopeKey } = useSession();
  const finance = session?.workspace.capabilities.includes('write_finance');
  const manager = session?.workspace.capabilities.includes(
    'manage_organization',
  );
  if (
    session?.workspace.organizationId !== organizationId ||
    (!finance && !manager)
  ) {
    return (
      <BrentwoodFundingWorkspacePage
        presentation="ledger"
        frameId="main-content"
        unavailable
      />
    );
  }
  return (
    <FundingCommands
      key={`${scopeKey}:${organizationId}`}
      organizationId={organizationId}
      finance={Boolean(finance)}
    />
  );
}

function FundingCommands({
  organizationId,
  finance,
}: {
  organizationId: string;
  finance: boolean;
}) {
  const { context, client } = useApiContext();
  const headers = apiHeaders(context);
  const [opportunityId, setOpportunityId] = useState('');
  const [applicationId, setApplicationId] = useState('');
  const [allocationId, setAllocationId] = useState('');
  const [claimId, setClaimId] = useState('');
  const opportunity = useCommandForm<FundingOpportunityDraft>({
    initial: {
      reference: '',
      title: '',
      amount: '',
      currency: 'USD',
      confirmed: false,
    },
    validate: (draft) =>
      formErrors<FundingOpportunityDraft>({
        reference: requiredError(draft.reference),
        title: requiredError(draft.title),
        amount: requiredError(draft.amount),
        currency: requiredError(draft.currency),
        confirmed: undefined,
      }),
    submit: async (draft, idempotencyKey) => {
      confirmed(draft);
      const record = unwrap(
        await client.POST('/api/v1/funding-opportunities', {
          headers,
          body: {
            sponsorId: organizationId,
            reference: draft.reference.trim(),
            title: draft.title.trim(),
            amount: positiveDecimal(draft.amount),
            currency: currencyCode(draft.currency),
            idempotencyKey,
          },
        }),
      );
      setOpportunityId(record.opportunityId);
      return record;
    },
  });
  const application = useCommandForm<FundingApplicationDraft>({
    initial: { opportunityId, amount: '', currency: 'USD', confirmed: false },
    draftKey: opportunityId,
    validate: (draft) =>
      formErrors<FundingApplicationDraft>({
        opportunityId: requiredError(draft.opportunityId),
        amount: requiredError(draft.amount),
        currency: requiredError(draft.currency),
        confirmed: undefined,
      }),
    submit: async (draft, idempotencyKey) => {
      confirmed(draft);
      const record = unwrap(
        await client.POST('/api/v1/funding-applications', {
          headers,
          body: {
            opportunityId: draft.opportunityId.trim(),
            applicantOrganizationId: organizationId,
            amount: positiveDecimal(draft.amount),
            currency: currencyCode(draft.currency),
            idempotencyKey,
          },
        }),
      );
      setApplicationId(record.applicationId);
      return record;
    },
  });
  const award = useCommandForm<FundingAwardDraft>({
    initial: {
      applicationId,
      deploymentId: '',
      learnerId: '',
      amount: '',
      quantity: '',
      unit: '',
      confirmed: false,
    },
    draftKey: applicationId,
    validate: (draft) =>
      formErrors<FundingAwardDraft>({
        applicationId: requiredError(draft.applicationId),
        deploymentId: requiredError(draft.deploymentId),
        learnerId: requiredError(draft.learnerId),
        amount: requiredError(draft.amount),
        quantity: requiredError(draft.quantity),
        unit: requiredError(draft.unit),
        confirmed: undefined,
      }),
    submit: async (draft, idempotencyKey) => {
      confirmed(draft);
      const record = unwrap(
        await client.POST(
          '/api/v1/funding-applications/{applicationId}/award',
          {
            headers,
            params: { path: { applicationId: draft.applicationId.trim() } },
            body: {
              deploymentId: draft.deploymentId.trim(),
              learnerId: draft.learnerId.trim(),
              amount: positiveDecimal(draft.amount),
              quantity: positiveDecimal(draft.quantity),
              unit: draft.unit.trim(),
              idempotencyKey,
            },
          },
        ),
      );
      setAllocationId(record.allocationId);
      return record;
    },
  });
  const claim = useCommandForm<FundingClaimDraft>({
    initial: { allocationId, amount: '', confirmed: false },
    draftKey: allocationId,
    validate: (draft) =>
      formErrors<FundingClaimDraft>({
        allocationId: requiredError(draft.allocationId),
        amount: requiredError(draft.amount),
        confirmed: undefined,
      }),
    submit: async (draft, idempotencyKey) => {
      confirmed(draft);
      const record = unwrap(
        await client.POST('/api/v1/funding-claims', {
          headers,
          body: {
            allocationId: draft.allocationId.trim(),
            amount: positiveDecimal(draft.amount),
            idempotencyKey,
          },
        }),
      );
      setClaimId(record.claimId);
      return record;
    },
  });
  const disbursement = useCommandForm<FundingDisbursementDraft>({
    initial: { claimId, amount: '', reference: '', confirmed: false },
    draftKey: claimId,
    validate: (draft) =>
      formErrors<FundingDisbursementDraft>({
        claimId: requiredError(draft.claimId),
        amount: requiredError(draft.amount),
        reference: requiredError(draft.reference),
        confirmed: undefined,
      }),
    submit: async (draft, idempotencyKey) => {
      confirmed(draft);
      return unwrap(
        await client.POST('/api/v1/funding-claims/{claimId}/disbursements', {
          headers,
          params: { path: { claimId: draft.claimId.trim() } },
          body: {
            amount: positiveDecimal(draft.amount),
            reference: draft.reference.trim(),
            idempotencyKey,
          },
        }),
      );
    },
  });
  return (
    <BrentwoodFundingWorkspacePage
      presentation="ledger"
      frameId="main-content"
      overviewHref={recordPath({
        kind: 'organization',
        organizationId: organizationId,
      })}
      application={application}
      {...(finance ? { opportunity, award, claim, disbursement } : {})}
    />
  );
}
