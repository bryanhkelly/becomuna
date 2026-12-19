import { ProgramsOverviewPage as ProgramsOverviewView } from '@becomuna/brentwood';
import { useSearchParams } from 'react-router-dom';
import { launchReturnHref } from '../lib/launch-setup.js';

/** Program administration destinations, in the order the work usually happens. */
const destinations = [
  {
    title: 'Program catalog',
    href: '/catalog',
    description:
      'Browse programs and their offering versions, and publish new ones.',
  },
  {
    title: 'Curriculum',
    href: '/curriculum',
    description:
      'Author, review and publish curriculum, local supplements and class tracks.',
  },
  {
    title: 'Deployments',
    href: '/deployments',
    description: 'Offer a program at your organization and create its classes.',
  },
  {
    title: 'Classes',
    href: '/classes',
    description:
      'Create classes, set registration and consent, and check roster readiness.',
  },
  {
    title: 'Admissions and capacity',
    href: '/enrollments',
    description:
      'Review applications, enroll learners, hold seats, manage waitlists and transfers.',
  },
  {
    title: 'Completion policy',
    href: '/completion',
    description: 'Publish completion policies and adopt them for classes.',
  },
] as const;

export function OverviewPage() {
  const [search] = useSearchParams();
  const returnToLaunchHref = launchReturnHref(search);
  return (
    <ProgramsOverviewView
      frameId="main-content"
      destinations={destinations}
      {...(returnToLaunchHref ? { returnToLaunchHref } : {})}
    />
  );
}
