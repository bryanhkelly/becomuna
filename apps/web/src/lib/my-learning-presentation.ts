import type {
  Collection,
  LearningClass,
  PersonalClassPlacement,
} from './learner-data.js';
import { formatDate } from './format.js';

type Category = 'active' | 'completed' | 'other';
type Tone = 'neutral' | 'info' | 'success' | 'attention';

export type MyLearningRow = {
  id: string;
  title: string;
  dates: string;
  delivery: string;
  status: { label: string; tone: Tone; category: Category };
  openAllowed: true;
  href: string;
};

function status(state: string | undefined): MyLearningRow['status'] {
  switch (state) {
    case 'active':
      return { label: 'In progress', tone: 'info', category: 'active' };
    case 'completed':
      return { label: 'Completed', tone: 'success', category: 'completed' };
    case 'pending':
      return { label: 'Pending', tone: 'attention', category: 'other' };
    case 'withdrawn':
      return { label: 'Withdrawn', tone: 'neutral', category: 'other' };
    case 'transferred':
      return { label: 'Transferred', tone: 'neutral', category: 'other' };
    case 'cancelled':
      return { label: 'Cancelled', tone: 'neutral', category: 'other' };
    default:
      return {
        label: 'Enrollment status unavailable',
        tone: 'neutral',
        category: 'other',
      };
  }
}

/** Map the scoped SDK resource to the shared page's presentation contract.
 * Personal history only enriches already-authorized class IDs. Neither class
 * lifecycle nor dates imply an enrollment outcome. Repeated placements must
 * not be merged into an invented single outcome; a partial history is not
 * sufficient to determine whether a placement is unique.
 */
export function projectMyLearning(
  classes: Collection<LearningClass>,
  placements?: Collection<PersonalClassPlacement>,
): Collection<MyLearningRow> {
  const states = new Map<string, string[]>();
  if (placements?.complete) {
    for (const row of placements.items) {
      const existing = states.get(row.classId) ?? [];
      existing.push(row.state);
      states.set(row.classId, existing);
    }
  }
  return {
    complete: classes.complete,
    items: classes.items.map((item) => {
      const matches = states.get(item.id);
      const zone = item.timezone ? { timeZone: item.timezone } : {};
      return {
        id: item.id,
        title: item.title,
        dates: [
          // A class's first and last days are days at its school.
          formatDate(item.startsAt, zone),
          item.endsAt ? formatDate(item.endsAt, zone) : '',
        ]
          .filter(Boolean)
          .join(' to '),
        delivery: item.deliveryMode,
        status: status(matches?.length === 1 ? matches[0] : undefined),
        openAllowed: true,
        href: '/learning/classes/' + encodeURIComponent(item.id),
      };
    }),
  };
}

/** Group only the enrollment categories already established by the projection. */
export function groupMyLearning(items: readonly MyLearningRow[]) {
  return (
    [
      { category: 'active', title: 'In progress' },
      { category: 'completed', title: 'Completed classes' },
      { category: 'other', title: 'Other classes' },
    ] as const
  ).map((group) => ({
    ...group,
    items: items.filter((item) => item.status.category === group.category),
  }));
}
