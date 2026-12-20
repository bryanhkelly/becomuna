import {
  Button,
  DiscoveryCollection,
  DiscoveryPage as BrentwoodDiscoveryPage,
  EmptyState,
  EntityCard,
  ProductIcon,
} from '@becomuna/brentwood';
import { useDeferredValue, useState } from 'react';
import { Link } from 'react-router-dom';
import { AvailableCurriculums } from '../components/marketplace-cards.js';
import { collectionView } from '../lib/collection-view.js';
import { formatDateTime } from '../lib/format.js';
import {
  curriculumCreatePath,
  curriculumPath,
  curriculumStateLabel,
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
          <EntityCard
            key={course.courseId}
            title={course.title}
            href={curriculumPath(course.courseId)}
            openLabel={'Open ' + course.title}
            eyebrow={course.code ?? 'Curriculum'}
            leading={<ProductIcon name="class" />}
            status={curriculumStateLabel(course.latestState)}
            facts={[
              { label: 'Version', value: String(course.latestRevision) },
              { label: 'Units', value: String(course.unitCount) },
              {
                label: 'Updated',
                value: formatDateTime(course.updatedAt),
              },
            ]}
          />
        ))}
      </DiscoveryCollection>
      <AvailableCurriculums />
    </BrentwoodDiscoveryPage>
  );
}
