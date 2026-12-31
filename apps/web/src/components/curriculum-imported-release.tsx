import { Button, Notice } from '@becomuna/brentwood';
import type { ReactNode } from 'react';
import { unwrap } from '../lib/api.js';
import {
  importedCourseOf,
  type ImportedCourse,
} from '../lib/curriculum-plan-import.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { CourseReleases } from './curriculum-course-release.js';
import { MutationNotice } from './mutation-notice.js';

type Refresh = readonly (() => Promise<void>)[];

/** Records the review of an imported course for the exact content that was
 * shown, and publishes it. */
export function ImportedCourseReleases({
  importId,
  courses,
  release,
  busy = false,
  refresh,
}: {
  importId: string;
  courses: readonly ImportedCourse[];
  release: ReturnType<typeof useSdkMutation<string>>;
  busy?: boolean;
  refresh: Refresh;
}) {
  const { client, organizationHeaders, operationId } = useScopedSdk();
  return (
    <>
      <CourseReleases
        courses={courses}
        pending={release.pending || busy}
        onReview={(course, decision) =>
          void release.execute(
            async (idempotencyKey) => {
              unwrap(
                await client.POST(
                  '/api/v1/curriculum/plan-imports/{importId}/courses/{courseVersionId}/reviews',
                  {
                    headers: organizationHeaders,
                    params: {
                      path: {
                        importId,
                        courseVersionId: course.courseVersionId,
                      },
                    },
                    body: {
                      operationId,
                      decision,
                      contentDigest: course.release.contentDigest,
                      idempotencyKey,
                    },
                  },
                ),
              );
              return decision === 'approved'
                ? `${course.title} is approved. You can publish it now.`
                : `${course.title} is declined.`;
            },
            {
              intent: JSON.stringify([
                decision,
                course.courseVersionId,
                course.release.contentDigest,
              ]),
              refresh,
            },
          )
        }
        onPublish={(course) =>
          void release.execute(
            async (idempotencyKey) => {
              unwrap(
                await client.POST('/api/v1/curriculum/publications', {
                  headers: organizationHeaders,
                  body: {
                    operationId,
                    courseVersionId: course.courseVersionId,
                    idempotencyKey,
                  },
                }),
              );
              return `${course.title} is published. Classes can use it now.`;
            },
            {
              intent: JSON.stringify(['publish', course.courseVersionId]),
              refresh,
            },
          )
        }
      />
      <MutationNotice
        error={release.error}
        refreshError={release.refreshError}
        accepted={release.accepted ? release.result : undefined}
      />
    </>
  );
}

/** One draft version's review and publication. A course that came from an
 * import is reviewed with its import, because only that review lets it be
 * published; any other version gets `children`. */
export function VersionRelease({
  courseVersionId,
  refresh,
  children,
}: {
  courseVersionId: string;
  refresh: Refresh;
  children: ReactNode;
}) {
  const { client, organizationHeaders, operationId, scopeKey } = useScopedSdk();
  const release = useSdkMutation<string>();
  const found = useSdkQuery(
    `${scopeKey}:imported-course:${operationId}:${courseVersionId}`,
    async (signal) => ({
      match: await importedCourseOf(client, organizationHeaders, {
        operationId,
        courseVersionId,
        signal,
      }),
    }),
  );
  const view = queryView(found, 'Loading this version.');
  if (view.kind === 'loading') return <p>{view.message}</p>;
  if (view.kind === 'error' || !found.data)
    return (
      <Notice tone="danger">
        {view.kind === 'error' ? view.message : 'This version did not load.'}{' '}
        <Button type="button" onClick={() => void found.refetch()}>
          Try again
        </Button>
      </Notice>
    );
  const { match } = found.data;
  if (!match) return <>{children}</>;
  return (
    <ImportedCourseReleases
      importId={match.importId}
      courses={[match.course]}
      release={release}
      refresh={[found.refetch, ...refresh]}
    />
  );
}
