import { Inline, Link } from '@becomuna/brentwood';
import { MyLearningPage as BrentwoodMyLearningPage } from '@becomuna/brentwood/pages';
import { Link as RouterLink } from 'react-router-dom';
import { CourseChangePanel } from '../components/course-change-panel.js';
import { CredentialReleaseList } from '../components/credential-release-list.js';
import { RecordList } from '../components/school-operations.js';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSession } from '../lib/session.js';

export function LearningCourseChangesPage() {
  const { session } = useSession();
  const learnerId = session?.actor.personId ?? '';
  const learnerName = session?.actor.givenName ?? 'You';
  return (
    <BrentwoodMyLearningPage
      frameId="main-content"
      classes={[]}
      onOpen={() => undefined}
      relatedNavigation={
        <Inline>
          <Link asChild>
            <RouterLink to="/learning">My Learning</RouterLink>
          </Link>
          <Link asChild>
            <RouterLink to="/learning/school">My school</RouterLink>
          </Link>
        </Inline>
      }
      overview={
        <CourseChangePanel
          learners={learnerId ? [{ value: learnerId, label: learnerName }] : []}
        />
      }
    />
  );
}

export function LearningSchoolPage() {
  const { client, headers, scopeKey } = useScopedSdk();
  const trips = useSdkQuery(`${scopeKey}:learner-field-trips`, async (signal) =>
    unwrap(await client.GET('/api/v1/me/field-trips', { headers, signal })),
  );
  const courses = useSdkQuery(
    `${scopeKey}:learner-course-changes`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/course-change-requests', {
          headers,
          signal,
        }),
      ),
  );
  return (
    <BrentwoodMyLearningPage
      frameId="main-content"
      classes={[]}
      onOpen={() => undefined}
      relatedNavigation={
        <Inline>
          {[
            { href: '/learning', label: 'My Learning' },
            { href: '/learning/course-changes', label: 'Course changes' },
            { href: '/learning/field-trips', label: 'Field trips' },
            { href: '/enrichment', label: 'Summer and after-school' },
            { href: '/learning/attendance', label: 'Attendance' },
            { href: '/learning/records', label: 'Issued academic records' },
            { href: '/learning/credentials', label: 'Certificates and badges' },
            { href: '/calendar', label: 'Calendar' },
            { href: '/conferences', label: 'Conferences' },
            { href: '/messages', label: 'Messages' },
            { href: '/notifications', label: 'Announcements' },
            { href: '/learning/support', label: 'Support and wellbeing' },
          ].map((item) => (
            <Link asChild key={item.href}>
              <RouterLink to={item.href}>{item.label}</RouterLink>
            </Link>
          ))}
        </Inline>
      }
      overview={
        <>
          <p>Assigned field trips</p>
          <RecordList
            query={trips}
            items={trips.data?.items}
            empty="No field trips assigned."
          >
            {(item) => (
              <p key={item.participantId}>
                {item.title}, {item.destination} ({item.participantState})
              </p>
            )}
          </RecordList>
          <p>Course-change requests</p>
          <RecordList
            query={courses}
            items={courses.data?.items}
            empty="No course-change requests."
          >
            {(item) => (
              <p key={item.id}>
                {item.kind} {item.classTitle}: {item.state}
              </p>
            )}
          </RecordList>
          <p>Records released to you</p>
          <CredentialReleaseList />
        </>
      }
    />
  );
}
