import { useAddressNames } from '../lib/use-address-name.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formatDateTime } from '../lib/format.js';
import {
  Button,
  EmptyState,
  Field,
  QueryState,
  Notice,
  Select,
  StatusBadge,
} from '@becomuna/brentwood';
import { LearnerWorkPage as BrentwoodLearnerWorkPage } from '@becomuna/brentwood/pages';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { iterateCollection } from '@becomuna/sdk';
import { unwrap } from '../lib/api.js';
import {
  collectLearningClasses,
  type Assignment,
  type LearningClass,
  type Submission,
} from '../lib/learner-data.js';
import { queryFailure, windowState } from '../lib/collection-view.js';
import { familyChildren, familyPath } from '../lib/family.js';
import { recordPath } from '../lib/record-routes.js';
import { useDependents, useFamilyClasses } from '../lib/family-queries.js';
import { useSdkQuery } from '../lib/query.js';
import { useState } from 'react';
import { useSession } from '../lib/session.js';
import { ChildAssignments } from '../components/family/child-assignments.js';
import { assignmentNeedsSubmission } from '../lib/work-queues.js';
import { GradesPanel } from '../components/class-grades-panel.js';

function AssignmentList({ item }: { item: LearningClass }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const assignments = useSdkQuery(
    `${scopeKey}:assignment-index:${item.id}`,
    (signal) =>
      iterateCollection<Assignment>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/classes/{classId}/assignments', {
              headers,
              signal,
              params: {
                path: { classId: item.id },
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 4, signal },
      ),
  );
  const submissions = useSdkQuery(
    `${scopeKey}:assignment-index-submissions:${item.id}`,
    (signal) =>
      iterateCollection<Submission>(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/classes/{classId}/my-submissions', {
              headers,
              signal,
              params: {
                path: { classId: item.id },
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 4, signal },
      ),
  );
  const status = (assignment: Assignment) =>
    assignmentNeedsSubmission(
      assignment.assignmentId,
      submissions.data?.items ?? [],
      submissions.data?.complete === true,
    );
  const ordered = [...(assignments.data?.items ?? [])].sort(
    (a, b) =>
      Number(status(b) === true) - Number(status(a) === true) ||
      (a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999'),
  );
  return (
    <QueryState
      loading={assignments.loading ? 'Loading assignments.' : undefined}
      error={
        assignments.error instanceof Error
          ? assignments.error.message
          : undefined
      }
      onRetry={() => void assignments.refetch()}
      isEmpty={
        !assignments.loading &&
        assignments.data?.complete === true &&
        assignments.data.items.length === 0
      }
      empty={<EmptyState title="No published assignments" />}
    >
      {submissions.loading ? <p>Checking submission history…</p> : null}
      {submissions.error ? (
        <Notice tone="attention">
          Submission status is unavailable.{' '}
          <Button
            variant="secondary"
            size="sm"
            type="button"
            onClick={() => void submissions.refetch().catch(() => undefined)}
          >
            Retry
          </Button>
        </Notice>
      ) : null}
      {submissions.data?.complete === false ? (
        <Notice tone="attention">
          Submission history is incomplete; outstanding work cannot be confirmed
          for every assignment.
        </Notice>
      ) : null}
      <ul className="workspace-list">
        {ordered.map((assignment) => (
          <li key={assignment.assignmentId}>
            <Link
              to={recordPath({
                kind: 'assignment',
                classId: item.id,
                assignmentId: assignment.assignmentId,
              })}
            >
              <strong>{assignment.title}</strong>
            </Link>
            <StatusBadge>
              {status(assignment) === true
                ? 'Needs submission'
                : status(assignment) === false
                  ? 'Submission recorded'
                  : 'Status unknown'}
            </StatusBadge>
            <small>
              {assignment.dueAt
                ? formatDateTime(assignment.dueAt)
                : 'No due date'}
            </small>
          </li>
        ))}
      </ul>
      {assignments.data && !assignments.data.complete ? (
        <Notice tone="attention">
          Additional assignments are available in this Class.
        </Notice>
      ) : null}
      <Link to={`/learning/classes/${item.id}?view=assignments`}>
        Open assignments and submissions
      </Link>
    </QueryState>
  );
}

export function LearnerWorkPage({ view }: { view: 'assignments' | 'grades' }) {
  const { client, context, scopeKey } = useScopedSdk();
  const [shownClasses, setShownClasses] = useState(10);
  const learning = useSdkQuery(`${scopeKey}:learner-work-classes`, (signal) =>
    collectLearningClasses({ api: context, client }, signal),
  );
  const classes = learning.data?.items ?? [];
  useAddressNames(learning.data?.items);
  return (
    <BrentwoodLearnerWorkPage
      frameId="main-content"
      view={view}
      context="Learning records for the selected, authorized account context."
      navigation={
        <p>
          <Link to="/learning">Back to My Learning</Link>
        </p>
      }
      state={windowState(
        learning,
        [],
        learning.data?.complete === false
          ? 'More Classes exist than are shown here.'
          : undefined,
      )}
      onRetry={() => void learning.refetch()}
      sections={classes.slice(0, shownClasses).map((item) => ({
        id: `${scopeKey}:${item.id}`,
        title: item.title,
        detail: item.state,
        content:
          view === 'assignments' ? (
            <AssignmentList item={item} />
          ) : (
            <>
              <GradesPanel classId={item.id} />
              <Link to={`/learning/classes/${item.id}?view=grades`}>
                Open Class results
              </Link>
            </>
          ),
      }))}
      {...(classes.length > shownClasses
        ? { onShowMore: () => setShownClasses((current) => current + 10) }
        : {})}
    />
  );
}

/** One child's released results in one class, opened from My Family. */
export function FamilyClassGradesPage() {
  const { classId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const { session } = useSession();
  const dependents = useDependents();
  const classes = useFamilyClasses();
  const children = familyChildren(dependents.data?.items ?? []);
  const asked = params.get('learnerId');
  const represented = session?.context.representedPersonId;
  // Without a child in the address: the one the account acts for, or the only
  // child in this class. Several children in one class are chosen by name.
  const placed = children.filter((child) =>
    classes.data?.items.some(
      (item) => item.classId === classId && item.personId === child.personId,
    ),
  );
  const candidates = placed.length ? placed : children;
  const child = asked
    ? children.find((item) => item.personId === asked)
    : (children.find((item) => item.personId === represented) ??
      (candidates.length === 1 ? candidates[0] : undefined));
  const title = classes.data?.items.find(
    (item) => item.classId === classId,
  )?.classTitle;
  const failure = queryFailure(dependents);
  const waiting =
    !dependents.data || (!asked && !classes.data && classes.error == null);
  return (
    <BrentwoodLearnerWorkPage
      frameId="main-content"
      view="grades"
      title={title ? `Work and results in ${title}` : 'Work and results'}
      subtitle={
        child?.name ?? 'Assignments, and results your school has released.'
      }
      navigation={
        <p>
          <Link to={familyPath(child?.personId)}>
            {child ? `Back to ${child.name}` : 'Back to My Family'}
          </Link>
        </p>
      }
      state={
        failure !== undefined
          ? { kind: 'error', message: failure }
          : waiting
            ? { kind: 'loading' }
            : asked && !child
              ? {
                  kind: 'restricted',
                  message: 'This learner is not available in My Family.',
                }
              : { kind: 'ready', rows: [] }
      }
      sections={
        child
          ? [
              {
                id: `${classId}:assignments`,
                title: 'Assignments',
                content: (
                  <ChildAssignments
                    classId={classId}
                    learnerId={child.personId}
                  />
                ),
              },
              {
                id: classId,
                title: 'Class results',
                content: (
                  <GradesPanel classId={classId} learnerId={child.personId} />
                ),
              },
            ]
          : [
              {
                id: 'choose',
                title: 'Choose a student',
                content: (
                  <Field label="Student">
                    <Select
                      value=""
                      onChange={(event) =>
                        setParams(
                          { learnerId: event.target.value },
                          { replace: true },
                        )
                      }
                    >
                      <option value="">Select a student</option>
                      {candidates.map((item) => (
                        <option key={item.personId} value={item.personId}>
                          {item.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                ),
              },
            ]
      }
    />
  );
}
