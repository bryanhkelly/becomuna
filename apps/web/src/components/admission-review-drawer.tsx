import {
  Avatar,
  Button,
  DisclosureSection,
  Drawer,
  Inline,
  Notice,
  RecordFacts,
  Stack,
  StatusBadge,
  Typography,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { RecordHistory } from './record-history.js';
import { unwrap } from '../lib/api.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import type { RegistrarApplication } from '../lib/admission-queries.js';
import { admissionStatus } from '../lib/admission-workflow.js';
import { formatDateTime } from '../lib/format.js';
import { usePersonHref } from '../lib/person-names.js';
import { recordPath } from '../lib/record-routes.js';
import { requestStatus } from '../lib/request-status.js';
import { AdmissionDecisionForm } from './admission-decision-form.js';
import { AdmissionOfferConditions } from './admission-offer-conditions.js';
import { ApplicationChecklist } from './application-checklist.js';
import { ApplicationReferences } from './application-references.js';
import { ApplicationDetailsPanel } from './application-details.js';
import { ApplicationDocuments } from './application-documents.js';
import { ConfirmedCommand } from './command-confirmation.js';
import { AdmissionReviewItems } from './admission-review-items.js';
import { EnrollmentDeferral } from './enrollment-deferral.js';
import { RecordConversations } from './messages/record-conversations.js';
import { PlaceAdmittedLearner } from './place-admitted-learner.js';

/**
 * The registrar review of one application beside the admissions queue:
 * the applicant and opportunity, review requests and notes, the decision,
 * and the resulting offer with its conditions and expiry.
 */
export function AdmissionReviewDrawer({
  application,
  onClose,
  refresh,
}: {
  application: RegistrarApplication;
  onClose: () => void;
  refresh: () => Promise<void>;
}) {
  const name = `${application.givenName} ${application.familyName}`;
  const personHref = usePersonHref()(application.personId);
  const [history, setHistory] = useState(false);
  const status = admissionStatus(application.state);
  const offer = application.offerId
    ? admissionStatus(application.offerState)
    : null;
  return (
    <Drawer
      open
      title={name}
      description={application.deploymentName}
      size="wide"
      onClose={onClose}
    >
      <Stack gap="relaxed">
        <Inline wrap={false}>
          <Avatar name={name} size="profile" />
          <Stack gap="compact">
            <Typography variant="section">{name}</Typography>
            <Typography tone="muted">{application.deploymentName}</Typography>
            <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
          </Stack>
        </Inline>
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
              label: 'Reason (staff only)',
              value: application.decisionReason ?? 'Not recorded',
            },
            {
              label: 'Decision date',
              value: formatDateTime(application.decidedAt, {
                empty: 'Not decided',
              }),
            },
          ]}
        />
        <Inline>
          {personHref ? (
            <Button asChild variant="secondary">
              <Link to={personHref}>Open {name}’s record</Link>
            </Button>
          ) : null}
          <Button asChild variant="secondary">
            <Link
              to={recordPath({
                kind: 'deployment',
                deploymentId: application.deploymentId,
              })}
            >
              Open {application.deploymentName}
            </Link>
          </Button>
        </Inline>
        {application.state === 'draft' ? (
          <p>{`You can write to ${name} here once the application is submitted.`}</p>
        ) : (
          <RecordConversations
            record={{ kind: 'application', id: application.applicationId }}
            title="Messages about this application"
            description="Conversations here stay with this application. Other staff do not see yours. Someone under 18 is written to through a guardian."
            subject={`Your application to ${application.deploymentName}`}
            unavailable={`Nobody can be written to about this application here. ${name} may have no account yet, or the decision was made more than 90 days ago. Use the contact details on the application.`}
          />
        )}
        <Notice tone="info">
          Accepting an offer does not enroll the person in a class. They choose
          one, or you enroll them below.
        </Notice>
        {application.state === 'draft' ? (
          <SubmitForApplicant application={application} refresh={refresh} />
        ) : null}
        <ApplicationChecklist
          key={`${application.state}:${application.offerState ?? ''}`}
          applicationId={application.applicationId}
        />
        <ApplicationDetailsPanel applicationId={application.applicationId} />
        <ApplicationReferences
          applicationId={application.applicationId}
          staff
        />
        <ApplicationDocuments
          applicationId={application.applicationId}
          applicationState={application.state}
          staff
        />
        <AdmissionDecisionForm application={application} refresh={refresh} />
        <AdmissionReviewItems
          applicationId={application.applicationId}
          applicationState={application.state}
          staff
          refresh={refresh}
        />
        <DisclosureSection
          title="History"
          collapsedSummary="What happened, who did it and when"
          open={history}
          onOpenChange={setHistory}
        >
          <RecordHistory
            kind="application"
            recordId={application.applicationId}
          />
        </DisclosureSection>
        {application.offerId && offer ? (
          <Stack>
            <RecordFacts
              label="Admission offer"
              items={[
                {
                  label: 'Offer',
                  value: (
                    <StatusBadge tone={offer.tone}>{offer.label}</StatusBadge>
                  ),
                },
                {
                  label: 'Offer ends',
                  value: formatDateTime(application.offerExpiresAt, {
                    empty: 'No end date',
                  }),
                },
              ]}
            />
            <AdmissionOfferConditions
              key={application.offerId}
              offerId={application.offerId}
              offerState={application.offerState}
              staff
              refresh={refresh}
            />
            {application.offerState === 'accepted' ? (
              <PlaceAdmittedLearner
                deploymentId={application.deploymentId}
                personId={application.personId}
                offerId={application.offerId}
                name={name}
                refresh={refresh}
              />
            ) : null}
            {['pending', 'accepted'].includes(application.offerState ?? '') ? (
              <EnrollmentDeferral
                about={{ offerId: application.offerId }}
                name={name}
                refresh={refresh}
              />
            ) : null}
          </Stack>
        ) : null}
      </Stack>
    </Drawer>
  );
}

/** A draft the school entered, or completed for a family, is submitted here. */
function SubmitForApplicant({
  application,
  refresh,
}: {
  application: RegistrarApplication;
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const name = `${application.givenName} ${application.familyName}`;
  return (
    <Inline>
      <ConfirmedCommand
        label="Submit for the applicant"
        spec={{
          title: 'Submit this application?',
          description: `Submit ${name}’s application for review. The details can no longer be changed.`,
          confirmLabel: 'Submit application',
          accepted: 'Application submitted.',
          run: async () =>
            unwrap(
              await client.POST(
                '/api/v1/applications/{applicationId}/submission',
                {
                  headers,
                  params: {
                    path: { applicationId: application.applicationId },
                  },
                },
              ),
            ),
          refresh: [refresh],
        }}
      />
    </Inline>
  );
}
