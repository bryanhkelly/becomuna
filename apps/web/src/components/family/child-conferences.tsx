import {
  DashboardPanel,
  Link,
  RecordList,
  RecordRow,
  Stack,
} from '@becomuna/brentwood';
import { Link as RouterLink } from 'react-router-dom';
import { conferenceWhen, upcomingConferences } from '../../lib/conferences.js';
import { useConferenceBookings } from '../../lib/conference-queries.js';

/** A child's booked conferences, and the way to book another. */
export function ChildConferences({
  learnerId,
  mayBook,
}: {
  learnerId: string;
  mayBook: boolean;
}) {
  const bookings = useConferenceBookings();
  const upcoming = upcomingConferences(
    (bookings.data?.items ?? []).filter((item) => item.learnerId === learnerId),
  );
  if (!mayBook && !upcoming.length) return null;
  return (
    <DashboardPanel title="Conferences">
      <Stack>
        <RecordList
          label="Upcoming conferences"
          presentation="plain"
          empty={
            bookings.error != null
              ? 'Your conferences could not be loaded.'
              : bookings.data
                ? 'No conference is booked.'
                : 'Loading conferences.'
          }
        >
          {upcoming.map((item) => (
            <RecordRow
              key={item.id}
              title={item.title}
              detail={conferenceWhen(item)}
            />
          ))}
        </RecordList>
        <span>
          <Link asChild>
            <RouterLink
              to={`/conferences?learnerId=${encodeURIComponent(learnerId)}`}
            >
              {mayBook ? 'Book or change a conference' : 'View conferences'}
            </RouterLink>
          </Link>
        </span>
      </Stack>
    </DashboardPanel>
  );
}
