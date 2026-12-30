import {
  Button,
  DashboardPanel,
  Drawer,
  EmptyState,
  Inline,
  Link,
  QueryState,
  RecordList,
  RecordRow,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { unwrap } from '../../lib/api.js';
import type { ChildClass } from '../../lib/family.js';
import { queryView } from '../../lib/page-state.js';
import { useSdkQuery } from '../../lib/query.js';
import { recordPath } from '../../lib/record-routes.js';
import { useScopedSdk } from '../../lib/use-scoped-sdk.js';
import {
  CourseChangeForm,
  CourseChangeRequests,
} from '../course-change-panel.js';

/** The child's classes that have a study group permission to give or review. A
 * class that could not be checked keeps its link, so nothing is hidden. */
function useStudyGroupPermissions(
  learnerId: string,
  classes: readonly ChildClass[],
) {
  const { client, headers, scopeKey } = useScopedSdk();
  const classIds = classes
    .filter((item) => item.current)
    .map((item) => item.classId)
    .sort();
  return useSdkQuery(
    `${scopeKey}:child-study-groups:${learnerId}:${classIds.join(',')}`,
    async (signal) => {
      const reads = await Promise.allSettled(
        classIds.map(async (classId) => {
          const page = unwrap(
            await client.GET(
              '/api/v1/classes/{classId}/study-group-guardian-consents',
              {
                headers,
                signal,
                params: { path: { classId }, query: { limit: 99 } },
              },
            ),
          );
          const items = page.items.filter(
            (item) => item.dependentId === learnerId,
          );
          return {
            classId,
            any: items.length > 0,
            waiting: items.some((item) => !item.decision),
          };
        }),
      );
      return reads.flatMap((read, index) =>
        read.status === 'rejected'
          ? [{ classId: classIds[index] ?? '', waiting: false }]
          : read.value.any
            ? [read.value]
            : [],
      );
    },
  );
}

/** A child's classes, each opening their grades, and requests to change them. */
export function ChildClasses({
  learnerId,
  childName,
  classes,
  query,
  mayReadGrades,
  mayRequest,
  requestsOpen,
}: {
  learnerId: string;
  childName: string;
  classes: readonly ChildClass[];
  query: {
    loading: boolean;
    error: unknown;
    data: unknown;
    refetch: () => Promise<void>;
  };
  /** The guardian's relationship covers grades. */
  mayReadGrades: boolean;
  /** The guardian's relationship covers enrollment requests. */
  mayRequest: boolean;
  requestsOpen: boolean;
}) {
  const permissions = useStudyGroupPermissions(learnerId, classes);
  const [request, setRequest] = useState<
    { kind: 'add' } | { kind: 'withdraw'; classId: string } | undefined
  >(undefined);
  return (
    <>
      <DashboardPanel
        title="Classes"
        action={
          mayRequest ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setRequest({ kind: 'add' })}
            >
              Add a class
            </Button>
          ) : undefined
        }
      >
        <QueryState
          state={queryView(query, 'Loading classes.')}
          onRetry={() => void query.refetch()}
        >
          <RecordList
            label="Classes"
            presentation="plain"
            empty={
              <EmptyState
                title="No classes to show"
                description={`Classes appear here once ${childName} is placed in one.`}
              />
            }
          >
            {classes.map((item) => {
              const permission = permissions.data?.find(
                (entry) => entry.classId === item.classId,
              );
              return (
                <RecordRow
                  key={item.classId}
                  title={item.title}
                  status={
                    item.current ? undefined : (
                      <StatusBadge tone="neutral">Not current</StatusBadge>
                    )
                  }
                  actions={
                    item.current && mayRequest ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`Request a change to ${item.title}`}
                        onClick={() =>
                          setRequest({
                            kind: 'withdraw',
                            classId: item.classId,
                          })
                        }
                      >
                        Request a change
                      </Button>
                    ) : undefined
                  }
                >
                  <Inline>
                    {mayReadGrades ? (
                      <Link asChild>
                        <RouterLink
                          aria-label={`Grades in ${item.title}`}
                          to={recordPath({
                            kind: 'class',
                            classId: item.classId,
                            view: { as: 'family-grades', learnerId },
                          })}
                        >
                          Grades
                        </RouterLink>
                      </Link>
                    ) : null}
                    {permission ? (
                      <Link asChild>
                        <RouterLink
                          aria-label={`Study group permission in ${item.title}`}
                          to={`/family/classes/${encodeURIComponent(item.classId)}/study-groups?learnerId=${encodeURIComponent(learnerId)}`}
                        >
                          {permission.waiting
                            ? 'Study group needs your permission'
                            : 'Study group permission'}
                        </RouterLink>
                      </Link>
                    ) : null}
                    {item.current ? (
                      <Link asChild>
                        <RouterLink
                          aria-label={`Messages about ${item.title}`}
                          to={`/messages?classId=${encodeURIComponent(item.classId)}`}
                        >
                          Messages
                        </RouterLink>
                      </Link>
                    ) : null}
                  </Inline>
                </RecordRow>
              );
            })}
          </RecordList>
        </QueryState>
      </DashboardPanel>
      {mayRequest ? (
        <DashboardPanel id="course-changes" title="Class change requests">
          <CourseChangeRequests learnerId={learnerId} />
        </DashboardPanel>
      ) : requestsOpen ? (
        <DashboardPanel id="course-changes" title="Class change requests">
          <p>
            Your relationship with {childName} does not cover class changes. Ask
            the school to add it.
          </p>
        </DashboardPanel>
      ) : null}
      <Drawer
        title={
          request?.kind === 'add' ? 'Add a class' : 'Request a class change'
        }
        description={`For ${childName}. The school reviews every request.`}
        open={request !== undefined}
        onClose={() => setRequest(undefined)}
      >
        {request ? (
          <CourseChangeForm learnerId={learnerId} initial={request} />
        ) : null}
      </Drawer>
    </>
  );
}
