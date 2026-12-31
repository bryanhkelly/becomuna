import { iterateCollection, type Page } from '@becomuna/sdk';

/** 19,800 learners: far above any one school day, so it only stops a runaway. */
const MAX_PAGES = 200;

/**
 * One learner's row on a day's roster. Reads page after page until the learner
 * is found. `complete` is false when the roster could not be read to its end
 * and the learner was not in the part that was read, so "no room arrival" is
 * never claimed for someone who was not looked for.
 */
export async function readRosterRow<T extends { enrollmentId: string }>(
  enrollmentId: string,
  load: (cursor: string | null) => Promise<Page<T>>,
  signal?: AbortSignal,
): Promise<{ row: T | undefined; complete: boolean }> {
  let row: T | undefined;
  const read = await iterateCollection<T>(
    async (cursor) => {
      const page = await load(cursor);
      row = page.items.find((item) => item.enrollmentId === enrollmentId);
      return row ? { items: [], nextCursor: null } : page;
    },
    { maxPages: MAX_PAGES, ...(signal ? { signal } : {}) },
  );
  return { row, complete: read.complete };
}
