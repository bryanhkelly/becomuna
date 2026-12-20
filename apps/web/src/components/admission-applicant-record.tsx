import {
  ActionFooter,
  Notice,
  Panel,
  RecordFacts,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import type { AdmissionApplication } from '../lib/admission-queries.js';
import {
  admissionStatus,
  applicantActions,
  applicantNextStep,
  applicationKey,
} from '../lib/admission-workflow.js';
import { formatDateTime } from '../lib/format.js';
import { readableCode } from '../lib/person-record.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { AdmissionOfferResponse } from './admission-offer-response.js';
import { AdmissionReviewItems } from './admission-review-items.js';
import { ConfirmedCommand } from './command-confirmation.js';

/** One application as its applicant or their representative sees it. */
export function AdmissionApplicantRecord({
  application,
  history,
  applicantName,
  opportunity,
  submissionOpen,
  refresh,
}: {
  application: AdmissionApplication;
  /** The applicant's complete history for this opportunity. */
  history: readonly AdmissionApplication[];
  applicantName: string;
  opportunity: string;
  submissionOpen: boolean;
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const { applicationId, deploymentId, personId } = application;
  const status = admissionStatus(application.state);
  const actions = applicantActions(application.state);
  return (
    <Panel
      title={`${applicantName} · ${opportunity}`}
      description="An application is not an admission offer or a Class enrollment."
    >
      <Stack>
        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
        <Notice tone="info">{applicantNextStep(application)}</Notice>
        <RecordFacts
          items={[
            {
              label: 'Submitted',
              value: formatDateTime(application.submittedAt, {
                empty: 'Not submitted',
              }),
            },
            {
              label: 'Decision',
              value: application.decision
                ? readableCode(application.decision)
                : 'Not decided',
            },
            {
              label: 'Decision date',
              value: formatDateTime(application.decidedAt, {
                empty: 'Not decided',
              }),
            },
          ]}
        />
        {actions.submitDraft || actions.withdraw ? (
          <ActionFooter>
            {actions.submitDraft ? (
              <ConfirmedCommand
                label="Submit application"
                variant="default"
                disabled={!submissionOpen}
                spec={{
                  title: 'Submit application?',
                  description:
                    'The school reviews your application. Submitting answers any open request from the school.',
                  confirmLabel: 'Submit application',
                  pendingLabel: 'Submitting application…',
                  accepted: 'Application submitted.',
                  // The draft's own key, so the server submits this draft.
                  run: async () =>
                    unwrap(
                      await client.POST('/api/v1/applications', {
                        headers,
                        body: {
                          deploymentId,
                          personId,
                          idempotencyKey: applicationKey(
                            deploymentId,
                            personId,
                            history,
                          ),
                        },
                      }),
                    ),
                  refresh: [refresh],
                }}
              />
            ) : null}
            {actions.withdraw ? (
              <ConfirmedCommand
                label="Withdraw application"
                spec={{
                  title: 'Withdraw application?',
                  description: `Withdraw ${applicantName}’s application to ${opportunity}? The school stops reviewing it, and you may need to contact admissions to apply again.`,
                  confirmLabel: 'Withdraw application',
                  pendingLabel: 'Withdrawing application…',
                  destructive: true,
                  accepted: 'Application withdrawn.',
                  run: async () =>
                    unwrap(
                      await client.POST(
                        '/api/v1/applications/{applicationId}/withdrawal',
                        { headers, params: { path: { applicationId } } },
                      ),
                    ),
                  refresh: [refresh],
                }}
              />
            ) : null}
          </ActionFooter>
        ) : null}
        {!submissionOpen && actions.submitDraft ? (
          <Notice tone="info">
            This opportunity is not open for applications.
          </Notice>
        ) : null}
        <AdmissionReviewItems
          applicationId={applicationId}
          applicationState={application.state}
          staff={false}
          refresh={refresh}
        />
        {application.offerId ? (
          <AdmissionOfferResponse
            key={application.offerId}
            offerId={application.offerId}
            offerState={application.offerState}
            offerExpiresAt={application.offerExpiresAt}
            applicantName={applicantName}
            opportunity={opportunity}
            refresh={refresh}
          />
        ) : null}
      </Stack>
    </Panel>
  );
}
