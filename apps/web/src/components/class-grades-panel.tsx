import type { ComponentProps } from 'react';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { Notice, RecordFacts, Panel, Stack } from '@becomuna/brentwood';
import { iterateCollection } from '@becomuna/sdk';
import { GradeBreakdownTable, UncategorizedNotice } from './grade-breakdown.js';
import { GradeReviewRequests } from './learner-requests.js';
import { RubricTable } from './rubric.js';
import { useLearnerRubrics } from '../lib/use-rubrics.js';
import { CollectionState } from './collection-state.js';
import { unwrap } from '../lib/api.js';
import { releasedGradeValue } from '../lib/learner-rules.js';
import { useSdkQuery } from '../lib/query.js';
import { formatDateTime as dateTime } from '../lib/format.js';
import {
  currentGradeLabel,
  gradeNumber,
  missingCountsText,
} from '../lib/grading.js';

/** Standing from released work, and the class result once it is final. */
function LearnerCurrentGrade({
  classId,
  learnerId,
}: {
  classId: string;
  learnerId: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const grade = useSdkQuery(
    `${scopeKey}:current-grade:${classId}:${learnerId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/learners/{learnerId}/classes/{classId}/current-grade',
          { headers, signal, params: { path: { learnerId, classId } } },
        ),
      ),
  );
  const data = grade.data;
  if (!data) return null;
  return (
    <Panel
      title="Current grade"
      description="Worked out from released work so far. It can change until a result is final."
    >
      <RecordFacts
        columns={3}
        items={[
          { label: 'Current grade', value: currentGradeLabel(data) },
          {
            label: 'Points',
            value: `${gradeNumber(data.earnedPoints)} of ${gradeNumber(data.possiblePoints)}`,
          },
          {
            label: 'Class result',
            value: data.finalLabel
              ? `${data.finalLabel}${data.finalPercentage ? ` (${gradeNumber(data.finalPercentage)}%)` : ''}`
              : 'Not final yet',
          },
          { label: 'Graded', value: data.scoredCount },
          { label: 'Missing', value: data.missingCount },
          { label: 'Excused', value: data.excusedCount },
        ]}
      />
      {data.breakdown ? (
        <>
          <GradeBreakdownTable breakdown={data.breakdown} />
          <UncategorizedNotice breakdowns={[data.breakdown]} />
        </>
      ) : null}
    </Panel>
  );
}

/** Work counted as missing that has no released result to show it. */
function LearnerMissingWork({
  classId,
  learnerId,
}: {
  classId: string;
  learnerId: string;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const missing = useSdkQuery(
    `${scopeKey}:missing-work:${classId}:${learnerId}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/learners/{learnerId}/classes/{classId}/missing-work',
              {
                headers,
                signal,
                params: {
                  path: { learnerId, classId },
                  query: { limit: 50, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { maxPages: 4, signal },
      ),
  );
  if (!missing.error && !missing.data?.items.length) return null;
  return (
    <Panel
      title="Missing work"
      description="Past its due time with nothing handed in. Work a teacher has already marked missing is with the released results below."
    >
      <CollectionState
        query={missing}
        itemCount={missing.data?.items.length ?? 0}
        loadingLabel="Loading missing work."
        emptyLabel="No missing work"
        incompleteLabel="More missing work may exist than is shown here."
      >
        <ul className="workspace-list">
          {missing.data?.items.map((item) => (
            <li key={item.id}>
              <strong>{item.title}</strong>
              <small>
                {[
                  item.dueAt
                    ? `${item.kind === 'assessment' ? 'Closed' : 'Due'} ${dateTime(item.dueAt)}`
                    : null,
                  item.maxPoints
                    ? `Worth ${gradeNumber(item.maxPoints)} points`
                    : null,
                  missingCountsText(item.countsAs, item.countsPercent),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </li>
          ))}
        </ul>
      </CollectionState>
    </Panel>
  );
}

function ScoredRubric({
  rubric,
}: {
  rubric: ComponentProps<typeof RubricTable> | undefined;
}) {
  return rubric ? <RubricTable {...rubric} /> : null;
}

export function GradesPanel({
  classId,
  learnerId: selected,
}: {
  classId: string;
  /** A guardian's child; otherwise the person the account represents. */
  learnerId?: string;
}) {
  const { client, session, headers, scopeKey } = useScopedSdk();
  const learnerId = selected ?? session?.context.representedPersonId ?? '';
  const rubrics = useLearnerRubrics(classId, learnerId);
  const scored = new Map(
    rubrics.data?.items
      .filter((row) => row.scores)
      .map((row) => [row.itemId, row]),
  );
  const grades = useSdkQuery(
    `${scopeKey}:gradebook:${classId}:${learnerId}`,
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET(
              '/api/v1/learners/{learnerId}/classes/{classId}/gradebook',
              {
                headers,
                signal,
                params: {
                  path: {
                    learnerId,
                    classId,
                  },
                  query: { limit: 50, ...(cursor ? { cursor } : {}) },
                },
              },
            ),
          ),
        { maxPages: 4, signal },
      ),
  );
  return (
    <Stack>
      <LearnerCurrentGrade classId={classId} learnerId={learnerId} />
      <LearnerMissingWork classId={classId} learnerId={learnerId} />
      <CollectionState
        query={grades}
        itemCount={grades.data?.items.length ?? 0}
        loadingLabel="Loading released gradebook items."
        emptyLabel="No released gradebook items"
        emptyDescription="Draft results and withheld grades are not exposed here."
        incompleteLabel="Additional released gradebook items may exist than are shown here."
      >
        <div className="page-stack">
          {grades.data?.items.map((item) => (
            <Panel
              key={item.id}
              title={item.title}
              description={
                item.releasedAt
                  ? `Released ${dateTime(item.releasedAt)}`
                  : 'Release timestamp unavailable'
              }
            >
              <RecordFacts
                columns={3}
                items={[
                  {
                    label: 'Points',
                    value: releasedGradeValue(
                      item.points === null ? null : gradeNumber(item.points),
                      item.disposition,
                    ),
                  },
                  {
                    label: 'Maximum',
                    value: item.maxPoints
                      ? `${gradeNumber(item.maxPoints)}${item.extraCredit ? ' (extra credit)' : ''}`
                      : 'Not specified',
                  },
                  { label: 'Feedback', value: item.feedback || 'None' },
                ]}
              />
              <ScoredRubric rubric={scored.get(item.itemId)} />
            </Panel>
          ))}
          {rubrics.error ? (
            <Notice tone="attention">
              Scores on each criterion could not be shown. Reload to try again.
            </Notice>
          ) : null}
        </div>
      </CollectionState>
      {learnerId ? (
        <GradeReviewRequests
          classId={classId}
          learnerId={learnerId}
          items={grades.data?.items ?? []}
        />
      ) : null}
    </Stack>
  );
}
