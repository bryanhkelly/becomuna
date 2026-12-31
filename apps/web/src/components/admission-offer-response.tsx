import {
  ActionFooter,
  Notice,
  Panel,
  RecordFacts,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { useAdmissionOfferConditions } from '../lib/admission-queries.js';
import { admissionStatus, offerResponse } from '../lib/admission-workflow.js';
import { formatDateTime } from '../lib/format.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useMyEnrollmentDeferrals } from '../lib/admission-follow-up.js';
import { formatDay } from './enrollment-deferral.js';
import { AdmissionOfferConditions } from './admission-offer-conditions.js';
import { ConfirmedCommand } from './command-confirmation.js';

/**
 * The applicant's admission offer: its expiry, its conditions, and the
 * accept or decline response. The learner's registrations still happen per
 * Class; an accepted offer is not a Class enrollment.
 */
export function AdmissionOfferResponse({
  offerId,
  offerState,
  offerExpiresAt,
  applicantName,
  opportunity,
  refresh,
}: {
  offerId: string;
  offerState: string | null;
  offerExpiresAt: string | null;
  applicantName: string;
  opportunity: string;
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const conditions = useAdmissionOfferConditions(offerId);
  const deferral = useMyEnrollmentDeferrals().data?.items.find(
    (item) => item.offerId === offerId,
  );
  const status = admissionStatus(offerState);
  const response = offerResponse({
    offerState,
    expiresAt: offerExpiresAt,
    now: Date.now(),
    conditions: conditions.error ? undefined : conditions.data?.items,
    conditionsComplete: conditions.data?.complete === true,
  });
  const respond = (answer: 'accept' | 'decline') => async () =>
    unwrap(
      await client.POST('/api/v1/admission-offers/{offerId}/responses', {
        headers,
        params: { path: { offerId } },
        body: { response: answer },
      }),
    );
  return (
    <Panel
      title="Admission offer"
      description="Review the offer and respond before it expires."
    >
      <Stack>
        <RecordFacts
          items={[
            {
              label: 'Offer state',
              value: (
                <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
              ),
            },
            {
              label: 'Offer expiry',
              value: formatDateTime(offerExpiresAt, {
                empty: 'No expiry recorded',
              }),
            },
          ]}
        />
        {deferral ? (
          <Notice tone="info">
            Your start was moved to {formatDay(deferral.returnOn)}. To start
            earlier, accept the offer and choose a class.
          </Notice>
        ) : null}
        <AdmissionOfferConditions
          offerId={offerId}
          offerState={offerState}
          staff={false}
          refresh={refresh}
        />
        {response.reason ? (
          <Notice tone="attention">{response.reason}</Notice>
        ) : null}
        {response.canAccept || response.canDecline ? (
          <ActionFooter>
            <ConfirmedCommand
              label="Accept offer"
              variant="default"
              disabled={!response.canAccept}
              spec={{
                title: 'Accept admission offer?',
                description: `Accept the offer for ${applicantName} to ${opportunity}. The school sees your response in its admissions queue. Register for a Class to take the place.`,
                confirmLabel: 'Accept offer',
                pendingLabel: 'Accepting offer…',
                accepted:
                  'Offer accepted. Register for a Class of this opportunity to complete enrollment.',
                run: respond('accept'),
                refresh: [refresh],
              }}
            />
            <ConfirmedCommand
              label="Decline offer"
              disabled={!response.canDecline}
              spec={{
                title: 'Decline admission offer?',
                description: `Decline the offer for ${applicantName} to ${opportunity}? The school sees your response, and you may need to contact admissions to apply again.`,
                confirmLabel: 'Decline offer',
                pendingLabel: 'Declining offer…',
                destructive: true,
                accepted: 'Offer declined. The school sees your response.',
                run: respond('decline'),
                refresh: [refresh],
              }}
            />
          </ActionFooter>
        ) : null}
      </Stack>
    </Panel>
  );
}
