import { DashboardPanel, Notice, Stack } from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../../lib/api.js';
import {
  useMyCourseChanges,
  useMyFieldTrips,
} from '../../lib/family-queries.js';
import { formatDateTimeRange } from '../../lib/format.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import { CourseChangeRequests } from '../course-change-panel.js';
import { RecordAction } from '../school-operations.js';

/**
 * What the school or the child is waiting for the guardian to answer. Nothing
 * is shown while nothing waits, unless a link asked for it.
 */
export function ChildRequests({
  learnerId,
  childName,
  tripsAsked,
}: {
  learnerId: string;
  childName: string;
  /** A link opened the field trip permission. */
  tripsAsked: boolean;
}) {
  const { client, headers } = useScopedSdk();
  const trips = useMyFieldTrips();
  const changes = useMyCourseChanges();
  // An answered trip leaves the list, so its answer is said here instead.
  const [answered, setAnswered] = useState<string>();
  const waitingTrips = (trips.data?.items ?? []).filter(
    (item) => item.learnerId === learnerId && item.canDecide,
  );
  const waitingChanges = (changes.data?.items ?? []).some(
    (item) => item.learnerId === learnerId && item.canApprove,
  );
  const failed = trips.error != null || changes.error != null;
  if (
    !waitingTrips.length &&
    !waitingChanges &&
    !failed &&
    !tripsAsked &&
    !answered
  )
    return null;
  return (
    <DashboardPanel id="field-trips" title="Waiting for your answer">
      <Stack gap="relaxed">
        {failed ? (
          <Notice tone="attention">
            Some requests could not be checked. Reload the page to try again.
          </Notice>
        ) : null}
        {answered ? <Notice tone="success">{answered}</Notice> : null}
        {waitingTrips.map((trip) => (
          <Stack key={trip.participantId}>
            <strong>Field trip: {trip.title}</strong>
            <span>
              {trip.destination}
              {trip.startsAt
                ? `, ${formatDateTimeRange(trip.startsAt, trip.endsAt)}`
                : ', date to be confirmed'}
            </span>
            {trip.permissionText ? <p>{trip.permissionText}</p> : null}
            {(['granted', 'denied'] as const).map((decision) => (
              <RecordAction
                key={decision}
                label={
                  decision === 'granted'
                    ? `Give permission for ${childName}`
                    : 'Decline'
                }
                accepted={
                  decision === 'granted'
                    ? 'Permission given.'
                    : 'Permission declined.'
                }
                secondary={decision === 'denied'}
                refresh={[trips.refetch]}
                run={async () => {
                  const result = unwrap(
                    await client.POST(
                      '/api/v1/field-trip-participants/{participantId}/permission',
                      {
                        headers,
                        params: {
                          path: { participantId: trip.participantId },
                        },
                        body: { decision },
                      },
                    ),
                  );
                  setAnswered(
                    decision === 'granted'
                      ? `You gave permission for ${trip.title}.`
                      : `You declined ${trip.title}.`,
                  );
                  return result;
                }}
              />
            ))}
          </Stack>
        ))}
        {waitingChanges ? (
          <CourseChangeRequests learnerId={learnerId} waitingOnly />
        ) : null}
        {!waitingTrips.length && !waitingChanges && !failed && !answered ? (
          <p>
            {trips.data && changes.data
              ? `Nothing for ${childName} is waiting for your answer.`
              : 'Checking what is waiting for you.'}
          </p>
        ) : null}
      </Stack>
    </DashboardPanel>
  );
}
