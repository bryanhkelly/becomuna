import type { paths } from '@becomuna/sdk';

export type SavedView =
  paths['/api/v1/me/saved-views']['get']['responses'][200]['content']['application/json']['items'][number];
export type SavedViewList = SavedView['list'];

/**
 * The address parameters a saved view of each list keeps, as the API allows
 * them, and those opening one clears: words someone typed, the record open
 * beside the list and the place in a long list are never part of a view.
 */
const parameters: Record<
  SavedViewList,
  { kept: readonly string[]; cleared: readonly string[] }
> = {
  people: {
    kept: ['roleCode', 'siteId', 'state', 'tag', 'list', 'favorites'],
    cleared: ['name', 'cursor', 'person'],
  },
  classes: { kept: ['view'], cleared: ['deployment', 'create'] },
  enrollments: {
    kept: ['queue', 'classId', 'deploymentId'],
    cleared: ['personId', 'application'],
  },
  documents: { kept: ['group'], cleared: [] },
  work: { kept: ['type'], cleared: [] },
  attendance: {
    kept: ['day', 'state', 'history'],
    cleared: ['learnerId', 'date'],
  },
};

/** The filters showing in the address that a view of this list would keep. */
export function currentFilters(
  list: SavedViewList,
  params: URLSearchParams,
): Record<string, string> {
  return Object.fromEntries(
    parameters[list].kept.flatMap((name) => {
      const value = params.get(name);
      return value ? [[name, value]] : [];
    }),
  );
}

/** The address with these filters in place of whatever it held for the list. */
export function withFilters(
  list: SavedViewList,
  params: URLSearchParams,
  filters: Readonly<Record<string, string>>,
): URLSearchParams {
  const next = new URLSearchParams(params);
  const { kept, cleared } = parameters[list];
  for (const name of [...kept, ...cleared]) next.delete(name);
  for (const name of kept) {
    const value = filters[name];
    if (value) next.set(name, value);
  }
  return next;
}

export function sameFilters(
  left: Readonly<Record<string, string>>,
  right: Readonly<Record<string, string>>,
) {
  const names = Object.keys(left);
  return (
    names.length === Object.keys(right).length &&
    names.every((name) => left[name] === right[name])
  );
}
