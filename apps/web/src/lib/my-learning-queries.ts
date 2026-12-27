import {
  collectLearningClasses,
  collectPersonalClassPlacements,
} from './learner-data.js';
import { projectMyLearning } from './my-learning-presentation.js';
import { isPersonalContext } from './personal-context.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/** The learner's classes with their enrollment status, for Home and My Learning. */
export function useMyLearningClasses() {
  const { client, context, scopeKey, session } = useScopedSdk();
  const personal = isPersonalContext(session);
  return useSdkQuery(`${scopeKey}:my-learning`, async (signal) => {
    const read = { api: context, client };
    const [classes, placements] = await Promise.all([
      collectLearningClasses(read, signal),
      personal
        ? collectPersonalClassPlacements(read, signal).catch(
            (cause: unknown) => {
              if (signal.aborted) throw cause;
              // Class states are unknown without placements; the page says
              // the list is partial instead of showing no state.
              return { items: [], complete: false };
            },
          )
        : Promise.resolve(undefined),
    ]);
    const projected = projectMyLearning(classes, placements);
    return placements && !placements.complete
      ? { ...projected, complete: false }
      : projected;
  });
}
