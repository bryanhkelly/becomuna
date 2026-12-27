import { useAddressNames } from '../lib/use-address-name.js';
import { ProgramsOverviewPage } from '@becomuna/brentwood/pages';
import { useSearchParams } from 'react-router-dom';
import { collectionView } from '../lib/collection-view.js';
import { useCollectionViewMode } from '../lib/collection-view-mode.js';
import { launchReturnHref } from '../lib/launch-setup.js';
import {
  programPath,
  programStatus,
  useOrganizationPrograms,
} from '../lib/programs.js';

/** Offerings, prices and completion policies are on each program. */
const destinations = [
  {
    title: 'All classes',
    href: '/classes',
    description:
      'Every class across your programs. Each program also lists its own.',
  },
] as const;

/**
 * Programs: the organization's programs as cards or a list. Each program
 * holds its own offerings, classes, learners and completion policies.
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
    />
  );
}
