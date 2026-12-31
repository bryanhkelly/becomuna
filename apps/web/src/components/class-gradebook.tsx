import {
  Button,
  Checkbox,
  DirectoryTable,
  EmptyState,
  Notice,
  Panel,
  Select,
  Stack,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import {
  classGradesKey,
  gradebookItemsKey,
  refreshGradePreviews,
} from '../lib/class-grade-queries.js';
import {
  breakdownText,
  currentGradeLabel,
  gradeNumber,
  type GradeBreakdown,
} from '../lib/grading.js';
import { localDateTimeInstant } from '../lib/personal-calendar.js';
import { useSdkQuery } from '../lib/query.js';
import {
  addPoints,
  scoreDrafts,
  scoreProblems,
  scoresBody,
  type CriterionScore,
  type ScoreDraft,
} from '../lib/rubrics.js';
import { useClassRubrics, useItemRubricScores } from '../lib/use-rubrics.js';
import { pointsWork } from '../lib/score-grid.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { AssessmentResultGovernance } from './assessment-result-governance.js';
import { StaffLearnerRequests } from './learner-requests.js';
import { UncategorizedNotice } from './grade-breakdown.js';
import { RubricEditor, RubricScoring, type WorkRubric } from './rubric.js';
import { MutationNotice } from './mutation-notice.js';
import {
  CorrectOfflineWork,
  RemovedWork,
  RemoveWork,
} from './published-work.js';
import { FeedbackInput } from './saved-comments.js';
import { ClassScoreGrid } from './class-score-grid.js';
import {
  formText,
  OperationForm,
  type OperationField,
} from './operation-form.js';

const resultsToFinish = ['add', 'release'] as const;
const itemsPath = '/api/v1/classes/{classId}/gradebook-items';
const resultsPath =
  '/api/v1/classes/{classId}/gradebook-items/{itemId}/results';
const categoryPath =
  '/api/v1/classes/{classId}/gradebook-items/{itemId}/category';
const extraCreditPath =
  '/api/v1/classes/{classId}/gradebook-items/{itemId}/extra-credit';
const gradesPath = '/api/v1/classes/{classId}/current-grades';
type Listed<P extends keyof paths> = paths[P] extends {
  get: {
    responses: { 200: { content: { 'application/json': { items: infer I } } } };
  };
}
  ? I extends readonly (infer Row)[]
    ? Row
    : never
  : never;
type Item = Listed<typeof itemsPath>;
type Result = Listed<typeof resultsPath>;
type Grade = Listed<typeof gradesPath>;
type ItemBody =
  paths[typeof itemsPath]['post']['requestBody']['content']['application/json'];
type ResultBody =
  paths[typeof resultsPath]['post']['requestBody']['content']['application/json'];

const dispositions: Record<ResultBody['disposition'], string> = {
  scored: 'Scored',
  missing: 'Missing',
  excused: 'Excused',
  ungraded: 'No grade',
  feedback_only: 'Feedback only',
};
const kinds: Record<ItemBody['category'], string> = {
  offline_work: 'Paper or offline work',
  participation: 'Participation',
  presentation: 'Presentation',
  other: 'Other',
};

function options<T extends string>(labels: Record<T, string>) {
  return (Object.keys(labels) as T[]).map((value) => ({
    value,
    label: labels[value],
  }));
}

function resultLabel(row: Result, maxPoints: string | null): string {
  if (!row.disposition) return row.submitted ? 'Handed in' : 'Nothing recorded';
  if (row.disposition !== 'scored' || row.points === null)
    return dispositions[row.disposition];
  return `${gradeNumber(row.points)}${maxPoints ? ` / ${gradeNumber(maxPoints)}` : ''}`;
}

function tableError(error: unknown) {
  return error instanceof Error ? { error: error.message } : {};
}

function RecordResult({
  classId,
  item,
  row,
  rubric,
  scores,
  refresh,
}: {
  classId: string;
  item: Item;
  row: Result;
  rubric: WorkRubric | undefined;
  scores: readonly CriterionScore[] | undefined;
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client, headers } = useScopedSdk();
  const correction = row.expectedHead > 0;
  const assessment = item.source === 'assessment';
  // Submitted work is scored in submission review, against what was handed in,
  // and an assessment from its result.
  const scored = !row.submitted && !assessment;
  const criteria = rubric?.criteria;
  const scoresOf = (value: unknown) =>
    (Array.isArray(value) ? value : []) as readonly ScoreDraft[];
  const choices = options(dispositions).filter(
    ({ value }) =>
      scored ||
      value === 'excused' ||
      (value === 'missing' && !row.submitted) ||
      (value === 'ungraded' && correction),
  );
  return (
    <Panel
      title={`${item.title}: ${row.givenName} ${row.familyName}`}
      description={
        assessment
          ? 'Scores come from the assessment. Here you can excuse this learner or mark the assessment missing.'
          : row.submitted
            ? 'This learner handed work in, so score it from their submission.'
            : 'Record a result for work done outside Becomuna. Missing and excused are shown to the learner at once.'
      }
    >
      <OperationForm
        fields={[
          {
            name: 'disposition',
            label: 'Result',
            type: 'select',
            required: true,
            options: choices,
            initialValue: choices[0]?.value ?? '',
          },
          ...(!scored
            ? []
            : ([
                criteria
                  ? {
                      name: 'rubric',
                      label: 'Score on each criterion',
                      wide: true,
                      initialValue: scoreDrafts(criteria, scores),
                      validate: (value, values) =>
                        values['disposition'] === 'scored' &&
                        Object.keys(scoreProblems(criteria, scoresOf(value)))
                          .length
                          ? 'Score every criterion within its points.'
                          : undefined,
                      renderControl: ({
                        id,
                        value,
                        values,
                        onChange,
                        disabled,
                      }) => (
                        <div id={id}>
                          <RubricScoring
                            criteria={criteria}
                            drafts={scoresOf(value)}
                            disabled={
                              disabled || values['disposition'] !== 'scored'
                            }
                            onChange={onChange}
                          />
                        </div>
                      ),
                    }
                  : {
                      name: 'points',
                      label: item.maxPoints
                        ? `Points out of ${gradeNumber(item.maxPoints)}`
                        : 'Points',
                      validate: (value, values) =>
                        values['disposition'] !== 'scored' ||
                        /^\d+(\.\d{1,6})?$/.test(formText(value).trim())
                          ? undefined
                          : 'Enter the points earned.',
                    },
                {
                  name: 'feedback',
                  label: 'Feedback for the learner',
                  type: 'textarea',
                  renderControl: ({ id, value, onChange, disabled }) => (
                    <FeedbackInput
                      id={id}
                      value={formText(value)}
                      onChange={onChange}
                      disabled={disabled}
                    />
                  ),
                },
              ] satisfies OperationField[])),
          {
            name: 'reason',
            label: 'Reason',
            description:
              'Needed to excuse work or change a recorded result. Kept in the grade history.',
            validate: (value, values) =>
              (correction || values['disposition'] === 'excused') &&
              !formText(value).trim()
                ? 'Give a reason.'
                : undefined,
          },
          {
            name: 'release',
            label: 'Show the learner now',
            type: 'checkbox',
            initialValue: true,
          },
        ]}
        submitLabel="Record result"
        successLabel="Result recorded."
        renderResult={() => null}
        refresh={refresh}
        onSubmit={async (values) => {
          const disposition = values[
            'disposition'
          ] as ResultBody['disposition'];
          const feedback = formText(values['feedback']).trim();
          const reason = formText(values['reason']).trim();
          return unwrap(
            await client.POST(resultsPath, {
              headers,
              params: { path: { classId, itemId: item.id } },
              body: {
                classEnrollmentId: row.classEnrollmentId,
                disposition,
                ...(disposition === 'scored'
                  ? criteria
                    ? {
                        points: String(
                          addPoints(
                            scoresOf(values['rubric']).map((s) => s.points),
                          ),
                        ),
                        rubricScores: scoresBody(scoresOf(values['rubric'])),
                      }
                    : { points: formText(values['points']).trim() }
                  : {}),
                ...(feedback ? { feedback } : {}),
                ...(reason ? { reason } : {}),
                release: values['release'] === true,
                expectedHead: row.expectedHead,
                idempotencyKey: formText(values['idempotencyKey']),
              },
            }),
          );
        }}
      />
    </Panel>
  );
}

function ItemResults({
  classId,
  item,
  version,
  refresh,
}: {
  classId: string;
  item: Item;
  /** Changes when scores were saved from the grid. */
  version: number;
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const [chosen, setChosen] = useState('');
  const results = useSdkQuery(
    `${scopeKey}:gradebook-results:${classId}:${item.id}:${version}`,
    (signal) =>
      iterateCollection<Result>(
        async (cursor) =>
          unwrap(
            await client.GET(resultsPath, {
              headers,
              signal,
              params: {
                path: { classId, itemId: item.id },
                query: { limit: 50, ...(cursor ? { cursor } : {}) },
              },
            }),
          ),
        { maxPages: 20, signal },
      ),
  );
  const rows = results.data?.items ?? [];
  const row = rows.find((entry) => entry.classEnrollmentId === chosen);
  const rubrics = useClassRubrics(classId);
  const rubric = rubrics.data?.items.find((entry) => entry.itemId === item.id);
  const rubricScores = useItemRubricScores(
    classId,
    rubric ? item.id : undefined,
  );
  const rubricReady =
    rubrics.data && (!rubric || rubricScores.data) ? true : false;
  const columns: DirectoryColumn<Result>[] = [
    {
      id: 'learner',
      title: 'Learner',
      render: (entry) => `${entry.givenName} ${entry.familyName}`,
    },
    {
      id: 'result',
      title: 'Result',
      render: (entry) => resultLabel(entry, item.maxPoints),
    },
    {
      id: 'release',
      title: 'Shown to learner',
      render: (entry) =>
        entry.releasedAt
          ? formatDateTime(entry.releasedAt)
          : entry.disposition
            ? 'Not yet'
            : '',
    },
    {
      id: 'action',
      title: 'Record',
      render: (entry) => (
        <Button
          size="sm"
          type="button"
          variant="outline"
          aria-label={`${entry.disposition ? 'Change' : 'Record'} result for ${entry.givenName} ${entry.familyName}`}
          onClick={() => setChosen(entry.classEnrollmentId)}
        >
          {entry.disposition ? 'Change' : 'Record'}
        </Button>
      ),
    },
  ];
  return (
    <>
      <Panel title={`Results: ${item.title}`}>
        <DirectoryTable
          label={`Results for ${item.title}`}
          caption="Each learner's latest result"
          rows={rows}
          columns={columns}
          rowKey={(entry) => entry.classEnrollmentId}
          loading={results.loading ? 'Loading results.' : false}
          {...tableError(results.error)}
          onRetry={() => void results.refetch()}
          empty={<EmptyState title="No learners to grade" />}
        />
        {results.data && !results.data.complete ? (
          <Notice tone="attention">More learners may exist.</Notice>
        ) : null}
        {item.source === 'manual' && item.maxPoints && item.countsAt ? (
          <CorrectOfflineWork
            classId={classId}
            item={{
              id: item.id,
              title: item.title,
              maxPoints: item.maxPoints,
              countsAt: item.countsAt,
            }}
          />
        ) : null}
        {item.source === 'assignment' ? (
          <Link to={`/teaching/classes/${classId}?view=assignments`}>
            Change this assignment
          </Link>
        ) : null}
        {item.source === 'assessment' ? null : (
          <RemoveWork classId={classId} itemId={item.id} title={item.title} />
        )}
      </Panel>
      {rubrics.error || rubricScores.error ? (
        <Notice tone="attention">
          The rubric could not be loaded, so results cannot be recorded yet.{' '}
          <Button
            size="sm"
            type="button"
            variant="secondary"
            onClick={() => {
              void rubrics.refetch().catch(() => undefined);
              void rubricScores.refetch().catch(() => undefined);
            }}
          >
            Retry
          </Button>
        </Notice>
      ) : null}
      {row && rubricReady ? (
        <RecordResult
          key={`${row.classEnrollmentId}:${rubric?.versionId ?? ''}`}
          classId={classId}
          item={item}
          row={row}
          rubric={rubric}
          scores={
            rubricScores.data?.items.find(
              (entry) => entry.classEnrollmentId === row.classEnrollmentId,
            )?.scores
          }
          refresh={[results.refetch, rubricScores.refetch, ...refresh]}
        />
      ) : null}
      {rubrics.data && item.maxPoints && item.source !== 'assessment' ? (
        <RubricEditor
          classId={classId}
          item={{ id: item.id, title: item.title, maxPoints: item.maxPoints }}
          rubric={rubric}
          others={rubrics.data.items.filter(
            (entry) => entry.itemId !== item.id,
          )}
          refresh={[rubrics.refetch]}
        />
      ) : null}
    </>
  );
}

/** The category one piece of work counts in, changed in place. */
function ItemCategory({
  classId,
  item,
  categories,
  refresh,
}: {
  classId: string;
  item: Item;
  categories: GradeBreakdown['categories'];
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client, headers } = useScopedSdk();
  const mutation = useSdkMutation<{ category: string }>();
  return (
    <>
      <Select
        aria-label={`Category of ${item.title}`}
        value={item.gradeCategory ?? ''}
        disabled={mutation.pending}
        onChange={(event) => {
          const category = event.target.value;
          void mutation.execute(
            async () =>
              unwrap(
                await client.PUT(categoryPath, {
                  headers,
                  params: { path: { classId, itemId: item.id } },
                  body: { category },
                }),
              ),
            { intent: category, refresh },
          );
        }}
      >
        {item.gradeCategory ? null : (
          <option value="" disabled>
            No category
          </option>
        )}
        {categories.map(({ key, name }) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </Select>
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
        accepted={undefined}
      />
    </>
  );
}

/** Whether one piece of work is extra credit, changed in place. */
function ItemExtraCredit({
  classId,
  item,
  refresh,
}: {
  classId: string;
  item: Item;
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client, headers } = useScopedSdk();
  const mutation = useSdkMutation<{ extraCredit: boolean }>();
  return (
    <>
      <Checkbox
        aria-label={`Extra credit: ${item.title}`}
        // Shows the new choice while it is being saved.
        checked={item.extraCredit !== mutation.pending}
        disabled={mutation.pending}
        onChange={(event) => {
          const extraCredit = event.target.checked;
          void mutation.execute(
            async () =>
              unwrap(
                await client.PUT(extraCreditPath, {
                  headers,
                  params: { path: { classId, itemId: item.id } },
                  body: { extraCredit },
                }),
              ),
            { intent: String(extraCredit), refresh },
          );
        }}
      />
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
        accepted={undefined}
      />
    </>
  );
}

const gradeColumns: DirectoryColumn<Grade>[] = [
  {
    id: 'learner',
    title: 'Learner',
    render: (row) => `${row.givenName} ${row.familyName}`,
  },
  {
    id: 'current',
    title: 'Current grade',
    render: (row) => currentGradeLabel(row),
  },
  {
    id: 'categories',
    title: 'Categories',
    render: (row) => breakdownText(row.breakdown),
  },
  {
    id: 'points',
    title: 'Points',
    render: (row) =>
      `${gradeNumber(row.earnedPoints)} / ${gradeNumber(row.possiblePoints)}`,
  },
  {
    id: 'work',
    title: 'Work',
    render: (row) =>
      `${row.scoredCount} graded · ${row.missingCount} missing · ${row.excusedCount} excused · ${row.waitingCount} waiting`,
  },
  {
    id: 'final',
    title: 'Class result',
    render: (row) => row.finalLabel ?? 'Not final',
  },
];

/** Where each learner stands, and results for work without a submission. */
export function ClassGradebook({
  classId,
  onRecorded,
}: {
  classId: string;
  onRecorded: () => Promise<void>;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const [chosen, setChosen] = useState('');
  const grades = useSdkQuery(classGradesKey(scopeKey, classId), (signal) =>
    iterateCollection<Grade>(
      async (cursor) =>
        unwrap(
          await client.GET(gradesPath, {
            headers,
            signal,
            params: {
              path: { classId },
              query: { limit: 50, ...(cursor ? { cursor } : {}) },
            },
          }),
        ),
      { maxPages: 20, signal },
    ),
  );
  const items = useSdkQuery(gradebookItemsKey(scopeKey, classId), (signal) =>
    iterateCollection<Item>(
      async (cursor) =>
        unwrap(
          await client.GET(itemsPath, {
            headers,
            signal,
            params: {
              path: { classId },
              query: { limit: 50, ...(cursor ? { cursor } : {}) },
            },
          }),
        ),
      { maxPages: 20, signal },
    ),
  );
  const item = items.data?.items.find((row) => row.id === chosen);
  const [recorded, setRecorded] = useState(0);
  const [gridSaved, setGridSaved] = useState(0);
  const gradeRows = grades.data?.items ?? [];
  // Every learner of a class has the same categories.
  const categories = gradeRows[0]?.breakdown?.categories ?? [];
  const settled = [
    grades.refetch,
    items.refetch,
    onRecorded,
    () => refreshGradePreviews(scopeKey, classId),
  ];
  const itemColumns: DirectoryColumn<Item>[] = [
    { id: 'title', title: 'Work', render: (row) => row.title },
    {
      id: 'points',
      title: 'Points',
      render: (row) =>
        row.maxPoints ? gradeNumber(row.maxPoints) : 'Not graded by points',
    },
    ...(categories.length
      ? [
          {
            id: 'category',
            title: 'Category',
            render: (row: Item) => (
              <ItemCategory
                classId={classId}
                item={row}
                categories={categories}
                refresh={settled}
              />
            ),
          },
        ]
      : []),
    {
      id: 'extra',
      title: 'Extra credit',
      render: (row) =>
        row.maxPoints ? (
          <ItemExtraCredit classId={classId} item={row} refresh={settled} />
        ) : (
          ''
        ),
    },
    {
      id: 'counts',
      title: 'Due or held',
      render: (row) =>
        row.countsAt ? formatDateTime(row.countsAt) : 'No date',
    },
    {
      id: 'recorded',
      title: 'Results',
      render: (row) => `${row.recordedCount} of ${row.learnerCount}`,
    },
    {
      id: 'open',
      title: 'Open',
      render: (row) => (
        <Button
          size="sm"
          type="button"
          variant={row.id === chosen ? 'secondary' : 'outline'}
          aria-label={`Open results for ${row.title}`}
          onClick={() => setChosen(row.id)}
        >
          Results
        </Button>
      ),
    },
  ];
  return (
    <Stack>
      <Panel
        title="Questions about grades"
        description="Learners and families asking you to look at a grade again."
      >
        <StaffLearnerRequests classId={classId} />
      </Panel>
      <AssessmentResultGovernance
        classId={classId}
        organizationId={undefined}
        steps={resultsToFinish}
      />
      <Panel
        title="Current grades"
        description="Where each learner stands from the work graded so far. This is not a final grade."
      >
        <DirectoryTable
          label="Current grades"
          caption="Learners and their standing today"
          rows={gradeRows}
          columns={gradeColumns.filter(
            ({ id }) => id !== 'categories' || categories.length,
          )}
          rowKey={(row) => row.classEnrollmentId}
          loading={grades.loading ? 'Working out current grades.' : false}
          {...tableError(grades.error)}
          onRetry={() => void grades.refetch()}
          empty={<EmptyState title="No learners to grade" />}
        />
        {grades.data && !grades.data.complete ? (
          <Notice tone="attention">More learners may exist.</Notice>
        ) : null}
        <UncategorizedNotice
          breakdowns={gradeRows.map((row) => row.breakdown)}
          staff
        />
        <Link to={`/teaching/classes/${classId}?view=period-grades`}>
          Set up categories, weights and final grades
        </Link>
      </Panel>
      {pointsWork(items.data?.items ?? []).length ? (
        <ClassScoreGrid
          classId={classId}
          items={items.data?.items ?? []}
          grades={gradeRows}
          categories={categories}
          version={recorded}
          refresh={[
            ...settled,
            () => {
              setGridSaved((count) => count + 1);
              return Promise.resolve();
            },
          ]}
        />
      ) : null}
      <Panel
        title="Graded work"
        description="Assignments, assessments, and work done outside Becomuna such as a paper test or a presentation. Extra credit adds points without raising the points possible, and not doing it costs nothing. In a weighted grade it counts once its category has other graded work."
      >
        <DirectoryTable
          label="Graded work"
          caption="Everything this class grades"
          rows={items.data?.items ?? []}
          columns={itemColumns}
          rowKey={(row) => row.id}
          loading={items.loading ? 'Loading graded work.' : false}
          {...tableError(items.error)}
          onRetry={() => void items.refetch()}
          empty={<EmptyState title="No graded work" />}
        />
        {items.data && !items.data.complete ? (
          <Notice tone="attention">More graded work may exist.</Notice>
        ) : null}
      </Panel>
      {item ? (
        <ItemResults
          key={item.id}
          classId={classId}
          item={item}
          version={gridSaved}
          refresh={[
            ...settled,
            () => {
              setRecorded((count) => count + 1);
              return Promise.resolve();
            },
          ]}
        />
      ) : null}
      <RemovedWork classId={classId} />
      <Panel title="Add offline work">
        <OperationForm
          fields={[
            { name: 'title', label: 'Name of the work', required: true },
            categories.length
              ? {
                  name: 'category',
                  label: 'Category',
                  type: 'select',
                  required: true,
                  options: categories.map(({ key, name }) => ({
                    value: key,
                    label: name,
                  })),
                }
              : {
                  name: 'category',
                  label: 'Kind',
                  type: 'select',
                  required: true,
                  options: options(kinds),
                  initialValue: 'offline_work',
                },
            {
              name: 'maxPoints',
              label: 'Points possible',
              required: true,
              validate: (value) =>
                /^\d+(\.\d{1,6})?$/.test(formText(value).trim()) &&
                Number(value) > 0
                  ? undefined
                  : 'Enter a number above zero.',
            },
            {
              name: 'countsAt',
              label: 'Due or held',
              type: 'datetime-local',
              required: true,
              description: 'Decides which grade the work counts toward.',
            },
          ]}
          draftKey={categories.map(({ key }) => key).join()}
          submitLabel="Add work"
          successLabel="Work added."
          renderResult={() => null}
          refresh={settled}
          onSuccess={({ itemId }: { itemId: string }) => setChosen(itemId)}
          onSubmit={async (values) =>
            unwrap(
              await client.POST(itemsPath, {
                headers,
                params: { path: { classId } },
                body: {
                  title: formText(values['title']).trim(),
                  ...(categories.length
                    ? {
                        category: 'offline_work',
                        gradeCategory: formText(values['category']),
                      }
                    : { category: values['category'] as ItemBody['category'] }),
                  maxPoints: formText(values['maxPoints']).trim(),
                  countsAt: localDateTimeInstant(values['countsAt']),
                  idempotencyKey: formText(values['idempotencyKey']),
                },
              }),
            )
          }
        />
      </Panel>
    </Stack>
  );
}
