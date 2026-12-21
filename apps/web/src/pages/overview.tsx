import {
  Button,
  DiscoveryCollection,
  DiscoveryPage as BrentwoodDiscoveryPage,
  EmptyState,
  EntityCard,
  ProductIcon,
} from '@becomuna/brentwood';
import { Link, useSearchParams } from 'react-router-dom';
import { AvailableCurriculums } from '../components/marketplace-cards.js';
import { collectionView } from '../lib/collection-view.js';
import { launchReturnHref } from '../lib/launch-setup.js';
import { programPath, useOrganizationPrograms } from '../lib/programs.js';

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

/**
 * The organization's programs as cards, the marketplace channel second, and
 * the program administration destinations last.
 */
export function OverviewPage() {
  const [search] = useSearchParams();
  const returnToLaunchHref = launchReturnHref(search);
  const programs = useOrganizationPrograms();
  const items = programs.data?.items ?? [];
  return (
    <BrentwoodDiscoveryPage
      frameId="main-content"
      title="Programs"
      subtitle="Your organization's programs, curriculum you can add, and where program work happens."
      actions={
        <>
          {returnToLaunchHref ? (
            <Button asChild variant="outline">
              <Link to={returnToLaunchHref}>Return to Launch Studio</Link>
            </Button>
          ) : null}
          <Button asChild>
            <Link to="/programs/new">Create program</Link>
          </Button>
        </>
      }
      state={collectionView(
        programs,
        // The page always has its destinations, so it is never empty.
        1,
        'Loading programs.',
        'More programs may exist beyond what was loaded.',
        'Programs could not be loaded.',
      )}
      onRetry={() => void programs.refetch().catch(() => undefined)}
    >
      <DiscoveryCollection
        title="Your programs"
        empty={
          <EmptyState
            kind="first-use"
            presentation="region"
            title="No programs yet"
            description="Create a program in Program Studio, or start from curriculum in the marketplace."
            actions={
              <Button asChild variant="secondary">
                <Link to="/programs/new">Create program</Link>
              </Button>
            }
          />
        }
      >
        {items.map((program) => (
          <EntityCard
            key={program.id}
            title={program.title}
            href={programPath(program.id)}
            openLabel={'Open ' + program.title}
            eyebrow="Program"
            leading={<ProductIcon name="program" />}
            status={program.status}
            facts={[
              {
                label: 'Offerings',
                value: String(program.offerings.length),
              },
            ]}
          />
        ))}
      </DiscoveryCollection>
      <AvailableCurriculums />
      <DiscoveryCollection title="Program administration">
        {destinations.map((destination) => (
          <EntityCard
            key={destination.href}
            title={destination.title}
            href={destination.href}
            openLabel={'Open ' + destination.title}
            subtitle={destination.description}
          />
        ))}
      </DiscoveryCollection>
    </BrentwoodDiscoveryPage>
  );
}
