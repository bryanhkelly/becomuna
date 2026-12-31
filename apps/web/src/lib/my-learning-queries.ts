import { unwrap } from './api.js';
import { collectLearningClasses } from './learner-data.js';
import {
  projectLearningClasses,
  projectMyLearning,
  type MyLearningRow,
} from './my-learning-presentation.js';
import type { MyLearning } from './my-learning.js';
import { isPersonalContext } from './personal-context.js';
import { useSdkQuery } from './query.js';
import { useScopedSdk } from './use-scoped-sdk.js';

interface MyLearningView {
  items: MyLearningRow[];
  complete: boolean;
  /** Only for the signed-in person's own learning. */
  summary?: MyLearning;
}

/**
 * The learner's classes with their enrollment status, for Home and My Learning.
 * Their own learning comes from one read of every school. Someone acting for
 * another person sees only the classes that person may open.
 */
export function useMyLearningClasses() {
  const { client, context, headers, scopeKey, session } = useScopedSdk();
  const personal = isPersonalContext(session);
  return useSdkQuery(
    `${scopeKey}:my-learning`,
    async (signal): Promise<MyLearningView> => {
      if (!personal)
        return projectLearningClasses(
          await collectLearningClasses({ api: context, client }, signal),
        );
      const summary = unwrap(
        await client.GET('/api/v1/me/learning', { headers, signal }),
      );
      return {
        items: projectMyLearning(summary),
        complete: summary.classes.length === summary.totals.classes,
        summary,
      };
    },
  );
}
