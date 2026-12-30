import {
  DirectoryTable,
  Notice,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import {
  gradeNumber,
  uncategorizedWork,
  type GradeBreakdown,
} from '../lib/grading.js';

type Category = GradeBreakdown['categories'][number];

/** Work a weighted grade cannot count until it has a category. */
export function UncategorizedNotice({
  breakdowns,
  staff = false,
}: {
  breakdowns: readonly (GradeBreakdown | null)[];
  staff?: boolean;
}) {
  const work = uncategorizedWork(breakdowns);
  if (!work.length) return null;
  return (
    <Notice tone="attention">
      Not in the grade, because it has no category: {work.join(', ')}.
      {staff ? ' Choose one under Graded work.' : ''}
    </Notice>
  );
}

/** What each category adds to one learner's grade. */
export function GradeBreakdownTable({
  breakdown,
}: {
  breakdown: GradeBreakdown;
}) {
  const weighted = breakdown.method === 'weighted_categories';
  const columns: DirectoryColumn<Category>[] = [
    { id: 'name', title: 'Category', render: (row) => row.name },
    ...(weighted
      ? [
          {
            id: 'weight',
            title: 'Weight',
            render: (row: Category) => `${row.weight ?? 0}%`,
          },
        ]
      : []),
    {
      id: 'percentage',
      title: 'Grade',
      render: (row) =>
        row.percentage === null
          ? 'Nothing graded yet'
          : `${gradeNumber(row.percentage)}%`,
    },
    {
      id: 'points',
      title: 'Points',
      render: (row) =>
        `${gradeNumber(row.earnedPoints)} / ${gradeNumber(row.possiblePoints)}`,
    },
    {
      id: 'dropped',
      title: 'Dropped scores',
      render: (row) => row.dropped.join(', ') || 'None',
    },
  ];
  return (
    <DirectoryTable
      label="Grade categories"
      caption="What each category adds to the grade"
      rows={breakdown.categories}
      columns={columns}
      rowKey={(row) => row.key}
    />
  );
}
