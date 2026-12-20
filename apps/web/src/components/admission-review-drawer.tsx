import {
  Avatar,
  Button,
  Drawer,
  Inline,
  Notice,
  RecordFacts,
  Stack,
  StatusBadge,
  Typography,
} from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import type { RegistrarApplication } from '../lib/admission-queries.js';
import { admissionStatus } from '../lib/admission-workflow.js';
import { formatDateTime } from '../lib/format.js';
import { recordPath } from '../lib/record-routes.js';
import { readableCode } from '../lib/person-record.js';
import { AdmissionDecisionForm } from './admission-decision-form.js';
import { AdmissionOfferConditions } from './admission-offer-conditions.js';
import { AdmissionReviewItems } from './admission-review-items.js';

/**
 * The registrar review of one application beside the admissions queue:
 * the applicant and opportunity, review requests and notes, the decision,
 * and the resulting offer with its conditions and expiry.
 */
export function AdmissionReviewDrawer({
  application,
  organizationId,
  onClose,
  refresh,
}: {
  application: RegistrarApplication;
  organizationId: string;
  onClose: () => void;
  refresh: () => Promise<void>;
}) {
  const name = `${application.givenName} ${application.familyName}`;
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
                ? readableCode(application.decision)
                : 'Not decided',
            },
            {
              label: 'Internal decision reason',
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
          {organizationId ? (
            <Button asChild variant="secondary">
              <Link
                to={recordPath({
                  kind: 'person',
                  organizationId,
                  personId: application.personId,
                })}
              >
                Open {name}’s record
              </Link>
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
        <Notice tone="info">
          Application, offer, consent, capacity and enrollment are independent
          records. An accepted offer does not place the learner in a Class.
        </Notice>
        <AdmissionDecisionForm application={application} refresh={refresh} />
        <AdmissionReviewItems
          applicationId={application.applicationId}
          applicationState={application.state}
          staff
          refresh={refresh}
        />
        {application.offerId && offer ? (
          <Stack>
            <RecordFacts
              label="Admission offer"
              items={[
                {
                  label: 'Offer state',
                  value: (
                    <StatusBadge tone={offer.tone}>{offer.label}</StatusBadge>
                  ),
                },
                {
                  label: 'Offer expiry',
                  value: formatDateTime(application.offerExpiresAt, {
                    empty: 'No expiry recorded',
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
          </Stack>
        ) : null}
      </Stack>
    </Drawer>
  );
}
