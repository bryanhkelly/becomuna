import { useAddressNames } from '../lib/use-address-name.js';
import { ProgramsOverviewPage } from '@becomuna/brentwood/pages';
import { useSearchParams } from 'react-router-dom';
import { AvailableCurriculums } from '../components/marketplace-cards.js';
import { collectionView } from '../lib/collection-view.js';
import { useCollectionViewMode } from '../lib/collection-view-mode.js';
import { launchReturnHref } from '../lib/launch-setup.js';
import {
  programPath,
  programStatus,
  useOrganizationPrograms,
} from '../lib/programs.js';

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
    title: 'Site programs',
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

/**
 * Programs: the organization's programs as cards or a list, the marketplace
 * channel second, and the program administration destinations last.
 */
export function OverviewPage() {
  const [search] = useSearchParams();
  const programs = useOrganizationPrograms();
  const items = programs.data?.items ?? [];
  useAddressNames(programs.data?.items);
  const [view, setView] = useCollectionViewMode('programs');
  return (
    <ProgramsOverviewPage
      frameId="main-content"
      destinations={destinations}
      returnToLaunchHref={launchReturnHref(search)}
      createProgramHref="/programs/new"
      view={view}
      onViewChange={setView}
      programsState={collectionView(
        programs,
        items.length,
        'Loading programs.',
        'More programs may exist beyond what was loaded.',
        'Programs could not be loaded.',
      )}
      onRetry={() => void programs.refetch().catch(() => undefined)}
      programs={items.map((program) => ({
        id: program.id,
        title: program.title,
        href: programPath(program.id),
        status: programStatus(program.status),
        ...(programs.data?.offeringsComplete
          ? { offeringCount: program.offerings.length }
          : {}),
        actionLabel: 'Open program',
      }))}
      marketplace={<AvailableCurriculums />}
    />
  );
}
