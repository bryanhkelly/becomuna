import { Inline, Link } from '@becomuna/brentwood';
import { MyLearningPage as BrentwoodMyLearningPage } from '@becomuna/brentwood/pages';
import { Link as RouterLink } from 'react-router-dom';
import { CourseChangePanel } from '../components/course-change-panel.js';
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
