import { useAddressNames } from '../lib/use-address-name.js';
import {
  Button,
  CurriculumCard,
  DirectoryTable,
  EmptyState,
  StatusBadge,
} from '@becomuna/brentwood';
import {
  DiscoveryCollection,
  DiscoveryPage as BrentwoodDiscoveryPage,
} from '@becomuna/brentwood/pages';
import { useDeferredValue, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AvailableCurriculums } from '../components/marketplace-cards.js';
import { collectionView } from '../lib/collection-view.js';
import { useCollectionViewMode } from '../lib/collection-view-mode.js';
import { formatDateTime } from '../lib/format.js';
import {
  curriculumCreatePath,
  curriculumPath,
  curriculumStatus,
  useOrganizationCurriculum,
} from '../lib/organization-curriculum.js';

/**
 * The organization's curriculum as cards, with curriculum it may add from
 * the marketplace as the second row.
 */
export function CurriculumCollectionPage() {
  const [query, setQuery] = useState('');
  const search = useDeferredValue(query);
  const curriculum = useOrganizationCurriculum(search);
  const items = curriculum.data?.items ?? [];
  useAddressNames(curriculum.data?.items, 'courseId');
  const [view, setView] = useCollectionViewMode('curriculum');
  const navigate = useNavigate();
  return (
    <BrentwoodDiscoveryPage
      frameId="main-content"
      title="Curriculum"
      subtitle="Curriculum your organization authors and publishes, and curriculum you can add from the marketplace."
      actions={
        <Button asChild>
          <Link to={curriculumCreatePath}>Create curriculum</Link>
        </Button>
      }
      state={collectionView(
        curriculum,
        // The marketplace row keeps the page useful with no curriculum yet.
        1,
        'Loading curriculum.',
        'More curriculum may exist beyond what was loaded.',
        'Curriculum could not be loaded.',
      )}
      onRetry={() => void curriculum.refetch().catch(() => undefined)}
    >
      <DiscoveryCollection
        title="Your curriculum"
        view={{
          value: view,
          onValueChange: setView,
          list: (
            <DirectoryTable
              label="Your curriculum"
              caption={
                items.length === 1
                  ? '1 curriculum'
                  : `${items.length} curriculums`
              }
              rows={items}
              rowKey={(row) => row.courseId}
              rowLabel={(row) => row.title}
              columns={[
                {
                  id: 'title',
                  title: 'Curriculum',
                  render: (row) => (
                    <Link to={curriculumPath(row.courseId)}>{row.title}</Link>
                  ),
                },
                { id: 'code', title: 'Code', render: (row) => row.code ?? '—' },
                {
                  id: 'state',
                  title: 'Status',
                  render: (row) => {
                    const status = curriculumStatus(row.latestState);
                    return (
                      <StatusBadge tone={status.tone}>
                        {status.label}
                      </StatusBadge>
                    );
                  },
                },
                {
                  id: 'version',
                  title: 'Version',
                  render: (row) => String(row.latestRevision),
                },
                {
                  id: 'units',
                  title: 'Units',
                  render: (row) => String(row.unitCount),
                },
                {
                  id: 'updated',
                  title: 'Updated',
                  render: (row) => formatDateTime(row.updatedAt),
                },
              ]}
              rowActionsPresentation="menu"
              rowActions={[
                {
                  id: 'open',
                  label: 'Open curriculum',
                  allowed: () => true,
                  onClick: (row) => void navigate(curriculumPath(row.courseId)),
                },
              ]}
            />
          ),
        }}
        search={{
          query,
          onQueryChange: setQuery,
          onFilterChange: () => undefined,
          searchLabel: 'Find curriculum',
          searchPlaceholder: 'Title or code',
          resultCount: items.length,
          resultCountLabel: (count) =>
            count === 1 ? '1 curriculum' : `${count} curriculums`,
          clearLabel: 'Clear search',
          onClear: () => setQuery(''),
          filtersLabel: 'Filters',
          filtersDialogLabel: 'Filter curriculum',
          showResultsLabel: (count) =>
            count === 1 ? 'Show 1 result' : `Show ${count} results`,
        }}
        empty={
          search.trim() ? (
            <EmptyState
              kind="matches"
              presentation="region"
              title="No curriculum matches"
              description="Try another title or code."
            />
          ) : (
            <EmptyState
              kind="first-use"
              presentation="region"
              title="No curriculum yet"
              description="Create curriculum, or add some from the marketplace below."
              actions={
                <Button asChild variant="secondary">
                  <Link to={curriculumCreatePath}>Create curriculum</Link>
                </Button>
              }
            />
          )
        }
      >
        {items.map((course) => (
          <CurriculumCard
            key={course.courseId}
            title={course.title}
            href={curriculumPath(course.courseId)}
            status={curriculumStatus(course.latestState)}
            code={course.code}
            revision={course.latestRevision}
            unitCount={course.unitCount}
            updated={'Updated ' + formatDateTime(course.updatedAt)}
            actionLabel="Open curriculum"
          />
        ))}
      </DiscoveryCollection>
      <AvailableCurriculums />
    </BrentwoodDiscoveryPage>
  );
}
