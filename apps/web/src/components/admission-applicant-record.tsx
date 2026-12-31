import {
  ActionFooter,
  DisclosureSection,
  Notice,
  Panel,
  RecordFacts,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { RecordHistory } from './record-history.js';
import type { AdmissionApplication } from '../lib/admission-queries.js';
import {
  admissionStatus,
  applicantActions,
  applicantNextStep,
} from '../lib/admission-workflow.js';
import { formatDateTime } from '../lib/format.js';
import { requestStatus } from '../lib/request-status.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { AdmissionOfferResponse } from './admission-offer-response.js';
import { AdmissionReviewItems } from './admission-review-items.js';
import { ApplicationChecklist } from './application-checklist.js';
import { ApplicationReferences } from './application-references.js';
import { ApplicationDetailsPanel } from './application-details.js';
import { ApplicationDocuments } from './application-documents.js';
import { ConfirmedCommand } from './command-confirmation.js';
import { RecordConversations } from './messages/record-conversations.js';

/** One application as its applicant or their representative sees it. */
export function AdmissionApplicantRecord({
  application,
  applicantName,
  opportunity,
  submissionOpen,
  refresh,
}: {
  application: AdmissionApplication;
  applicantName: string;
  opportunity: string;
  submissionOpen: boolean;
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const { applicationId } = application;
  const [history, setHistory] = useState(false);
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
                ? requestStatus(application.decision).label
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
        <ApplicationChecklist
          key={`${application.state}:${application.offerState ?? ''}`}
          applicationId={applicationId}
        />
        <ApplicationDetailsPanel applicationId={applicationId} />
        <ApplicationReferences applicationId={applicationId} staff={false} />
        <ApplicationDocuments
          applicationId={applicationId}
          applicationState={application.state}
          staff={false}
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
                  // Addressed by the application itself, so a draft created
                  // with any key (including older random ones) is submitted.
                  run: async () =>
                    unwrap(
                      await client.POST(
                        '/api/v1/applications/{applicationId}/submission',
                        { headers, params: { path: { applicationId } } },
                      ),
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
            Applications are not open now, so this one cannot be sent. Contact
            the school if you still want to apply.
          </Notice>
        ) : null}
        <AdmissionReviewItems
          applicationId={applicationId}
          applicationState={application.state}
          staff={false}
          refresh={refresh}
        />
        <RecordConversations
          record={{ kind: 'application', id: applicationId }}
          title="Messages with admissions"
          description="Questions and answers about this application."
          subject={`Application to ${opportunity}`.slice(0, 120)}
        />
        <DisclosureSection
          title="History"
          collapsedSummary="What happened with this application"
          open={history}
          onOpenChange={setHistory}
        >
          <RecordHistory kind="application" recordId={applicationId} own />
        </DisclosureSection>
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
