import { Inline, Link } from '@becomuna/brentwood';
import {
  FamilyPage as FamilyView,
  MyLearningPage as LearningView,
  ProfessionalProfilePage as ProfileView,
} from '@becomuna/brentwood/pages';
import { Link as RouterLink } from 'react-router-dom';
import { FamilyApplications } from '../components/my-applications.js';

export function FamilyLaunchPage() {
  return (
    <FamilyView
      frameId="main-content"
      dependents={{ kind: 'ready' }}
      dependentItems={[]}
      authorities={{ kind: 'ready' }}
      authorityItems={[]}
      revocation={{ kind: 'idle' }}
      onRevoke={() => undefined}
      placements={{ kind: 'ready' }}
      placementItems={[]}
      links={{
        supportHref: '/family/support',
        attendanceHref: '/family/attendance',
        recordsHref: '/family/records',
        reportCardsHref: '/family/report-cards',
        credentialsHref: '/family/credentials',
        calendarHref: '/calendar',
        conferencesHref: '/conferences',
        notificationsHref: '/notifications',
        discoverHref: '/discover',
        schoolHref: '/family',
      }}
      releasedResultsForm={<FamilyApplications />}
      schoolActions={
        <Inline>
          <Link asChild>
            <RouterLink to="/discover">Find a program</RouterLink>
          </Link>
          <Link asChild>
            <RouterLink to="/family">Open family home</RouterLink>
          </Link>
          <Link asChild>
            <RouterLink to="/family/health">Send a health update</RouterLink>
          </Link>
        </Inline>
      }
    />
  );
}

export function StudentLaunchPage() {
  return (
    <LearningView
      frameId="main-content"
      classes={[]}
      onOpen={() => undefined}
      relatedNavigation={
        <Inline>
          <Link asChild>
            <RouterLink to="/learning">My Learning</RouterLink>
          </Link>
          <Link asChild>
            <RouterLink to="/learning/course-changes">
              Course choices
            </RouterLink>
          </Link>
          <Link asChild>
            <RouterLink to="/me/settings/profile">Student profile</RouterLink>
          </Link>
          <Link asChild>
            <RouterLink to="/learning/school">My school</RouterLink>
          </Link>
        </Inline>
      }
    />
  );
}

export function StaffLaunchPage() {
  return (
    <ProfileView
      frameId="main-content"
      presentation="editor"
      state={{ kind: 'ready' }}
      selectedTab="edit"
      onTabChange={() => undefined}
      publication={
        <Inline>
          <Link asChild>
            <RouterLink to="/me/professional-profile">
              Qualifications and professional profile
            </RouterLink>
          </Link>
          <Link asChild>
            <RouterLink to="/me/role-invitation">Role invitations</RouterLink>
          </Link>
        </Inline>
      }
    />
  );
}
