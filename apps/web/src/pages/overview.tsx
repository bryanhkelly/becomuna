import {
  Button,
  DiscoveryCollection,
  DiscoveryPage as BrentwoodDiscoveryPage,
  EmptyState,
  DirectoryTable,
  EntityCard,
  ProgramCard,
  StatusBadge,
} from '@becomuna/brentwood';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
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
  const [view, setView] = useCollectionViewMode();
  const navigate = useNavigate();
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
        view={{
          value: view,
          onValueChange: setView,
          list: (
            <DirectoryTable
              label="Your programs"
              caption={
                items.length === 1 ? '1 program' : `${items.length} programs`
              }
              rows={items}
              rowKey={(row) => row.id}
              rowLabel={(row) => row.title}
              columns={[
                {
                  id: 'title',
                  title: 'Program',
                  render: (row) => (
                    <Link to={programPath(row.id)}>{row.title}</Link>
                  ),
                },
                {
                  id: 'status',
                  title: 'Status',
                  render: (row) => {
                    const status = programStatus(row.status);
                    return (
                      <StatusBadge tone={status.tone}>
                        {status.label}
                      </StatusBadge>
                    );
                  },
                },
                {
                  id: 'offerings',
                  title: 'Offerings',
                  render: (row) => String(row.offerings.length),
                },
              ]}
              rowActionsPresentation="menu"
              rowActions={[
                {
                  id: 'open',
                  label: 'Open program',
                  allowed: () => true,
                  onClick: (row) => void navigate(programPath(row.id)),
                },
              ]}
            />
          ),
        }}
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
          <ProgramCard
            key={program.id}
            title={program.title}
            href={programPath(program.id)}
            status={programStatus(program.status)}
            offeringCount={program.offerings.length}
            actionLabel="Open program"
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
