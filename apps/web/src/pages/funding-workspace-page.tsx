import {
  EmptyState,
  PageFrame,
  PageHeader,
  WorkspaceNotice,
  WorkspacePanel,
} from '@becomuna/brentwood';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  OperationForm,
  formText,
  type OperationField,
} from '../components/operation-form.js';
import { apiHeaders, createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { currencyCode, positiveDecimal } from '../lib/finance-input.js';
import { useSession } from '../lib/session.js';

const amountField = { name: 'amount', label: 'Amount', required: true };
const currencyField = {
  name: 'currency',
  label: 'Currency code',
  initialValue: 'USD',
  required: true,
};
const confirmField: OperationField = {
  name: 'confirmed',
  label: 'Confirm authority and agreed terms',
  type: 'checkbox',
};

function confirmed(values: Record<string, unknown>) {
  if (!values['confirmed']) {
    throw new Error('Confirm authority and terms first.');
  }
}

function amount(values: Record<string, unknown>) {
  return positiveDecimal(formText(values['amount']));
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
      <PageFrame id="main-content" tabIndex={-1}>
        <EmptyState title="Funding workspace unavailable" kind="records" />
      </PageFrame>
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
  const { context } = useApiContext();
  const client = useMemo(() => createApi(context), [context]);
  const headers = apiHeaders(context);
  const [opportunityId, setOpportunityId] = useState('');
  const [applicationId, setApplicationId] = useState('');
  const [allocationId, setAllocationId] = useState('');
  const [claimId, setClaimId] = useState('');
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Institutional commerce"
        title="Funding and sponsorship"
        subtitle="Publish opportunities, submit applications and record authorized funding decisions."
      />
      <Link to={`/organizations/${organizationId}`}>Organization overview</Link>
      <WorkspaceNotice tone="attention">
        These are canonical funding ledger commands. They do not send money.
        Existing opportunities, applications and awards require known record
        references because the API has no funding directories.
      </WorkspaceNotice>
      {finance ? (
        <WorkspacePanel title="Publish funding opportunity">
          <OperationForm
            fields={[
              {
                name: 'reference',
                label: 'Opportunity reference',
                required: true,
              },
              { name: 'title', label: 'Opportunity title', required: true },
              amountField,
              currencyField,
              confirmField,
            ]}
            submitLabel="Publish opportunity"
            onSubmit={async (values) => {
              confirmed(values);
              const record = unwrap(
                await client.POST('/api/v1/funding-opportunities', {
                  headers,
                  body: {
                    sponsorId: organizationId,
                    reference: formText(values['reference']).trim(),
                    title: formText(values['title']).trim(),
                    amount: amount(values),
                    currency: currencyCode(formText(values['currency'])),
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                }),
              );
              setOpportunityId(record.opportunityId);
              return record;
            }}
          />
        </WorkspacePanel>
      ) : null}
      <WorkspacePanel title="Submit funding application">
        <OperationForm
          key={opportunityId}
          fields={[
            {
              name: 'opportunityId',
              label: 'Funding opportunity reference',
              initialValue: opportunityId,
              required: true,
            },
            amountField,
            currencyField,
            confirmField,
          ]}
          submitLabel="Submit application"
          onSubmit={async (values) => {
            confirmed(values);
            const record = unwrap(
              await client.POST('/api/v1/funding-applications', {
                headers,
                body: {
                  opportunityId: formText(values['opportunityId']).trim(),
                  applicantOrganizationId: organizationId,
                  amount: amount(values),
                  currency: currencyCode(formText(values['currency'])),
                  idempotencyKey: formText(values['idempotencyKey']),
                },
              }),
            );
            setApplicationId(record.applicationId);
            return record;
          }}
        />
      </WorkspacePanel>
      {finance ? (
        <>
          <WorkspacePanel
            title="Award funding"
            description="Only the authorized sponsor can approve an application and allocate funding to an eligible deployment and beneficiary."
          >
            <OperationForm
              key={applicationId}
              fields={[
                {
                  name: 'applicationId',
                  label: 'Application reference',
                  initialValue: applicationId,
                  required: true,
                },
                {
                  name: 'deploymentId',
                  label: 'Deployment reference',
                  required: true,
                },
                {
                  name: 'learnerId',
                  label: 'Beneficiary reference',
                  required: true,
                },
                amountField,
                {
                  name: 'quantity',
                  label: 'Authorized benefit quantity',
                  required: true,
                },
                {
                  name: 'unit',
                  label: 'Benefit unit',
                  required: true,
                },
                confirmField,
              ]}
              submitLabel="Approve award"
              onSubmit={async (values) => {
                confirmed(values);
                const record = unwrap(
                  await client.POST(
                    '/api/v1/funding-applications/{applicationId}/award',
                    {
                      headers,
                      params: {
                        path: {
                          applicationId: formText(
                            values['applicationId'],
                          ).trim(),
                        },
                      },
                      body: {
                        deploymentId: formText(values['deploymentId']).trim(),
                        learnerId: formText(values['learnerId']).trim(),
                        amount: amount(values),
                        quantity: positiveDecimal(formText(values['quantity'])),
                        unit: formText(values['unit']).trim(),
                        idempotencyKey: formText(values['idempotencyKey']),
                      },
                    },
                  ),
                );
                setAllocationId(record.allocationId);
                return record;
              }}
            />
          </WorkspacePanel>
          <WorkspacePanel title="Submit funding claim">
            <OperationForm
              key={allocationId}
              fields={[
                {
                  name: 'allocationId',
                  label: 'Allocation reference',
                  initialValue: allocationId,
                  required: true,
                },
                amountField,
                confirmField,
              ]}
              submitLabel="Submit claim"
              onSubmit={async (values) => {
                confirmed(values);
                const record = unwrap(
                  await client.POST('/api/v1/funding-claims', {
                    headers,
                    body: {
                      allocationId: formText(values['allocationId']).trim(),
                      amount: amount(values),
                      idempotencyKey: formText(values['idempotencyKey']),
                    },
                  }),
                );
                setClaimId(record.claimId);
                return record;
              }}
            />
          </WorkspacePanel>
          <WorkspacePanel
            title="Reconcile received disbursement"
            description="Record an independently verified receipt. This does not initiate a bank transfer."
          >
            <OperationForm
              key={claimId}
              fields={[
                {
                  name: 'claimId',
                  label: 'Claim reference',
                  initialValue: claimId,
                  required: true,
                },
                amountField,
                {
                  name: 'reference',
                  label: 'Verified receipt reference',
                  required: true,
                },
                {
                  name: 'confirmed',
                  label: 'Confirm funds were actually received',
                  type: 'checkbox',
                },
              ]}
              submitLabel="Record disbursement"
              onSubmit={async (values) => {
                confirmed(values);
                return unwrap(
                  await client.POST(
                    '/api/v1/funding-claims/{claimId}/disbursements',
                    {
                      headers,
                      params: {
                        path: {
                          claimId: formText(values['claimId']).trim(),
                        },
                      },
                      body: {
                        amount: amount(values),
                        reference: formText(values['reference']).trim(),
                        idempotencyKey: formText(values['idempotencyKey']),
                      },
                    },
                  ),
                );
              }}
            />
          </WorkspacePanel>
        </>
      ) : null}
    </PageFrame>
  );
}
