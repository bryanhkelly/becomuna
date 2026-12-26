import { Inline, Link } from '@becomuna/brentwood';
import { MyLearningPage as BrentwoodMyLearningPage } from '@becomuna/brentwood/pages';
import { Link as RouterLink } from 'react-router-dom';
import { OperationForm, formText } from '../components/operation-form.js';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSession } from '../lib/session.js';

export function LearningCourseChangesPage() {
  const { client, headers, scopeKey } = useScopedSdk();
  const { session } = useSession();
  const learnerId = session?.actor.personId ?? '';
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
          <Link asChild>
            <RouterLink to="/learning">My Learning</RouterLink>
          </Link>
          <Link asChild>
            <RouterLink to="/learning/school">My school</RouterLink>
          </Link>
        </Inline>
      }
      overview={
        <>
          <OperationForm
            fields={[
              {
                name: 'kind',
                label: 'Request',
                required: true,
                type: 'select',
                options: [
                  { value: 'add', label: 'Add a class' },
                  { value: 'drop', label: 'Drop a class' },
                  { value: 'withdraw', label: 'Withdraw from a class' },
                ],
              },
              { name: 'classId', label: 'Class', required: true },
              {
                name: 'classEnrollmentId',
                label: 'Current class enrollment, when dropping',
              },
            ]}
            submitLabel="Send course-change request"
            successLabel="Course-change request sent."
            refresh={[courses.refetch]}
            onSubmit={async (values) =>
              unwrap(
                await client.POST('/api/v1/course-change-requests', {
                  headers,
                  body: {
                    learnerId,
                    kind: formText(values['kind']) as
                      'add' | 'drop' | 'withdraw',
                    classId: formText(values['classId']).trim(),
                    ...(formText(values['classEnrollmentId']).trim()
                      ? {
                          classEnrollmentId: formText(
                            values['classEnrollmentId'],
                          ).trim(),
                        }
                      : {}),
                    idempotencyKey: String(values.idempotencyKey),
                  },
                }),
              )
            }
          />
          <ul>
            {(courses.data?.items ?? []).map((item) => (
              <li key={item.id}>
                {item.kind} {item.classTitle}: {item.state}
                {item.guardianState === 'pending'
                  ? ' Waiting for guardian approval.'
                  : ''}
              </li>
            ))}
          </ul>
        </>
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
          <ul>
            {(trips.data?.items ?? []).map((item) => (
              <li key={item.participantId}>
                {item.title} · {item.destination} ({item.participantState})
              </li>
            ))}
          </ul>
          <p>Course-change requests</p>
          <ul>
            {(courses.data?.items ?? []).map((item) => (
              <li key={item.id}>
                {item.kind} {item.classTitle}: {item.state}
              </li>
            ))}
          </ul>
        </>
      }
    />
  );
}
