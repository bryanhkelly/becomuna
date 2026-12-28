import { Panel, RecordList, RecordRow } from '@becomuna/brentwood';
import { useState, type ReactNode } from 'react';
import { apiHeaders, unwrap } from '../lib/api.js';
import { currencyCode, positiveDecimal } from '../lib/finance-input.js';
import { fundingUnits, type MyFunding } from '../lib/funding.js';
import type { OperationField } from '../lib/operation-draft.js';
import { referenceError } from '../lib/organization-sections.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { DrawerAction } from './drawer-action.js';
import { formText, OperationForm } from './operation-form.js';
import { choiceField } from './record-choice.js';
import { personField, recordField } from './record-selectors.js';

const amount: OperationField = {
  name: 'amount',
  label: 'Amount',
  required: true,
};
const currency: OperationField = {
  name: 'currency',
  label: 'Currency',
  required: true,
  initialValue: 'USD',
};
const confirmation: OperationField = {
  name: 'confirmed',
  label: 'I may agree to this for the organization',
  type: 'checkbox',
  required: true,
};
const reference = (
  name: string,
  label: string,
  description: string,
  initialValue: string,
): OperationField => ({
  name,
  label,
  description,
  required: true,
  initialValue,
  validate: referenceError,
});

function confirmed(values: Record<string, unknown>) {
  if (values['confirmed'] !== true)
    throw new Error('Confirm that you may agree to this.');
}

/** Funding between a sponsor and the organizations it funds. The sponsor picks
 * its own records; an applicant types the opportunity's reference, because
 * organizations do not browse each other's records. */
export function OrganizationFunding({
  organizationId,
  decides,
}: {
  organizationId: string;
  decides: boolean;
}) {
  const { client, context } = useScopedSdk();
  const headers = apiHeaders(context);
  // Each step starts from the record the last one made here.
  const [made, setMade] = useState({
    opportunityId: '',
    applicationId: '',
    allocationId: '',
    claimId: '',
  });
  const row = (title: string, detail: string, action: ReactNode) => (
    <RecordRow key={title} title={title} detail={detail} actions={action} />
  );
  return (
    <Panel
      title="Funding"
      description="Money a sponsor gives for learners. A sponsor gives the opportunity reference to the organizations that may apply."
    >
      <RecordList label="Funding">
        {row(
          'Ask for funding',
          'Apply for an opportunity a sponsor published.',
          <DrawerAction
            label="Apply"
            title="Ask for funding"
            description="The sponsor decides on your application."
          >
            <OperationForm
              compact
              submitLabel="Send application"
              successLabel="Application sent. The sponsor sees it."
              fields={[
                reference(
                  'opportunityId',
                  'Opportunity reference',
                  'The sponsor gives you this.',
                  made.opportunityId,
                ),
                amount,
                currency,
                confirmation,
              ]}
              onSubmit={async (values) => {
                confirmed(values);
                return unwrap(
                  await client.POST('/api/v1/funding-applications', {
                    headers,
                    body: {
                      opportunityId: formText(values['opportunityId']).trim(),
                      applicantOrganizationId: organizationId,
                      amount: positiveDecimal(formText(values['amount'])),
                      currency: currencyCode(formText(values['currency'])),
                      idempotencyKey: values.idempotencyKey,
                    },
                  }),
                );
              }}
              onSuccess={({ applicationId }) =>
                setMade((current) => ({ ...current, applicationId }))
              }
            />
          </DrawerAction>,
        )}
        {decides
          ? [
              row(
                'Offer funding',
                'Publish an opportunity other organizations can apply for.',
                <DrawerAction
                  label="Publish"
                  title="Offer funding"
                  description="Give its reference to the organizations that may apply."
                >
                  <OperationForm
                    compact
                    submitLabel="Publish opportunity"
                    successLabel="Opportunity published."
                    fields={[
                      { name: 'title', label: 'Title', required: true },
                      {
                        name: 'reference',
                        label: 'Your own reference',
                        required: true,
                        description: 'For example Grant 2027-04.',
                      },
                      amount,
                      currency,
                      confirmation,
                    ]}
                    onSubmit={async (values) => {
                      confirmed(values);
                      return unwrap(
                        await client.POST('/api/v1/funding-opportunities', {
                          headers,
                          body: {
                            sponsorId: organizationId,
                            reference: formText(values['reference']).trim(),
                            title: formText(values['title']).trim(),
                            amount: positiveDecimal(formText(values['amount'])),
                            currency: currencyCode(
                              formText(values['currency']),
                            ),
                            idempotencyKey: values.idempotencyKey,
                          },
                        }),
                      );
                    }}
                    onSuccess={({ opportunityId }) =>
                      setMade((current) => ({ ...current, opportunityId }))
                    }
                  />
                </DrawerAction>,
              ),
              row(
                'Award an application',
                'Approve funding for one learner in one site program.',
                <DrawerAction
                  label="Award"
                  title="Award an application"
                  description="Only the sponsor can approve it."
                >
                  <OperationForm
                    compact
                    submitLabel="Award funding"
                    successLabel="Funding awarded."
                    fields={[
                      choiceField(
                        {
                          name: 'applicationId',
                          label: 'Application',
                          required: true,
                          initialValue: made.applicationId,
                        },
                        organizationId,
                        'funding_application',
                      ),
                      recordField(
                        {
                          name: 'deploymentId',
                          label: 'Site program',
                          required: true,
                        },
                        organizationId,
                        'deployment',
                      ),
                      personField(
                        {
                          name: 'learnerId',
                          label: 'Learner',
                          required: true,
                        },
                        organizationId,
                      ),
                      amount,
                      {
                        name: 'quantity',
                        label: 'How much it covers',
                        required: true,
                      },
                      {
                        name: 'unit',
                        label: 'Counted in',
                        required: true,
                        options: fundingUnits,
                      },
                      confirmation,
                    ]}
                    onSubmit={async (values) => {
                      confirmed(values);
                      return unwrap(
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
                              deploymentId: formText(values['deploymentId']),
                              learnerId: formText(values['learnerId']),
                              amount: positiveDecimal(
                                formText(values['amount']),
                              ),
                              quantity: positiveDecimal(
                                formText(values['quantity']),
                              ),
                              unit: formText(
                                values['unit'],
                              ) as MyFunding['unit'],
                              idempotencyKey: values.idempotencyKey,
                            },
                          },
                        ),
                      );
                    }}
                    onSuccess={({ allocationId }) =>
                      setMade((current) => ({ ...current, allocationId }))
                    }
                  />
                </DrawerAction>,
              ),
              row(
                'Claim awarded funding',
                'Ask the sponsor to pay what was awarded.',
                <DrawerAction
                  label="Claim"
                  title="Claim awarded funding"
                  description="The claim cannot be more than the award."
                >
                  <OperationForm
                    compact
                    submitLabel="Send claim"
                    successLabel="Claim sent."
                    fields={[
                      choiceField(
                        {
                          name: 'allocationId',
                          label: 'Awarded funding',
                          required: true,
                          initialValue: made.allocationId,
                        },
                        organizationId,
                        'funding_allocation',
                      ),
                      amount,
                      confirmation,
                    ]}
                    onSubmit={async (values) => {
                      confirmed(values);
                      return unwrap(
                        await client.POST('/api/v1/funding-claims', {
                          headers,
                          body: {
                            allocationId: formText(
                              values['allocationId'],
                            ).trim(),
                            amount: positiveDecimal(formText(values['amount'])),
                            idempotencyKey: values.idempotencyKey,
                          },
                        }),
                      );
                    }}
                    onSuccess={({ claimId }) =>
                      setMade((current) => ({ ...current, claimId }))
                    }
                  />
                </DrawerAction>,
              ),
              row(
                'Record money received',
                'Match a payment that arrived to its claim. This does not move money.',
                <DrawerAction
                  label="Record"
                  title="Record money received"
                  description="Check the payment has arrived first."
                >
                  <OperationForm
                    compact
                    submitLabel="Record payment"
                    successLabel="Payment recorded."
                    fields={[
                      choiceField(
                        {
                          name: 'claimId',
                          label: 'Claim',
                          required: true,
                          initialValue: made.claimId,
                        },
                        organizationId,
                        'funding_claim',
                      ),
                      amount,
                      {
                        name: 'receipt',
                        label: 'Bank or payment receipt',
                        required: true,
                      },
                      {
                        name: 'confirmed',
                        label: 'The money has arrived',
                        type: 'checkbox',
                        required: true,
                      },
                    ]}
                    onSubmit={async (values) => {
                      if (values['confirmed'] !== true)
                        throw new Error('Confirm that the money has arrived.');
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
                              amount: positiveDecimal(
                                formText(values['amount']),
                              ),
                              reference: formText(values['receipt']).trim(),
                              idempotencyKey: values.idempotencyKey,
                            },
                          },
                        ),
                      );
                    }}
                  />
                </DrawerAction>,
              ),
            ]
          : null}
      </RecordList>
    </Panel>
  );
}
