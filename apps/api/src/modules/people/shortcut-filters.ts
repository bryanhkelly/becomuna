/** The lists whose filters a person may save under a name. */
export const savedViewLists = [
  'people',
  'classes',
  'enrollments',
  'documents',
  'work',
  'attendance',
] as const;
export type SavedViewList = (typeof savedViewLists)[number];

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const choice = /^[a-z][a-z0-9_-]{0,63}$/;
const flag = /^1$/;

/**
 * The address parameters each list may save, and what each may hold: a choice
 * the list offers or the id of a record it filters by. Words someone typed,
 * which may name a person, and the record open beside the list are never saved.
 */
const allowed: Record<SavedViewList, Record<string, RegExp>> = {
  people: {
    roleCode: choice,
    siteId: uuid,
    state: choice,
    tag: uuid,
    list: uuid,
    favorites: flag,
  },
  classes: { view: /^(state:[a-z_]{1,40}|deployment:[0-9a-f-]{36})$/ },
  enrollments: { queue: choice, classId: uuid, deploymentId: uuid },
  documents: { group: choice },
  work: { type: choice },
  attendance: { day: choice, state: choice, history: choice },
};

/** Whether these are filters this list may save. */
export function savableFilters(
  list: SavedViewList,
  filters: Readonly<Record<string, string>>,
) {
  const entries = Object.entries(filters);
  return (
    entries.length > 0 &&
    entries.every(
      ([name, value]) =>
        Object.hasOwn(allowed[list], name) && allowed[list][name]?.test(value),
    )
  );
}

/** The kinds of record a person can mark as a favorite. */
export type FavoriteKind =
  'organization' | 'class' | 'deployment' | 'program' | 'event' | 'person';
