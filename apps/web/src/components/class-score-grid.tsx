import {
  ActionFooter,
  Button,
  Checkbox,
  ClassScoreMatrix,
  EmptyState,
  Field,
  Input,
  Notice,
  Panel,
  Select,
  Stack,
  UnsavedChangesNotice,
} from '@becomuna/brentwood';
import { iterateCollection, type paths } from '@becomuna/sdk';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { formatDate } from '../lib/format.js';
import {
  currentGradeLabel,
  gradeNumber,
  type GradeBreakdown,
} from '../lib/grading.js';
import {
  pointsWork,
  scoreCell,
  scoreChanges,
  scoreKey,
  type ScoreItem,
  type ScoreRow,
} from '../lib/score-grid.js';
import { useSdkQuery } from '../lib/query.js';
import { useUnsavedChangesRegistration } from '../lib/unsaved-changes.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';

const resultsPath =
  '/api/v1/classes/{classId}/gradebook-items/{itemId}/results';
const scoresPath = '/api/v1/classes/{classId}/gradebook-scores';
type Result =
  paths[typeof resultsPath]['get']['responses'][200]['content']['application/json']['items'][number];

const COLUMNS = 6;
const CURRENT = 'current-grade';

/** Every learner's work side by side, with scores typed and saved together. */
export function ClassScoreGrid({
  classId,
  items: work,
  grades,
  categories,
  version,
  refresh,
}: {
  classId: string;
  items: readonly ScoreItem[];
  /** Where each learner stands, shown beside their scores. */
  grades: readonly {
    classEnrollmentId: string;
    percentage: string | null;
    label: string | null;
  }[];
  categories: GradeBreakdown['categories'];
  /** Changes when a result was recorded outside the grid. */
  version: number;
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const [start, setStart] = useState(0);
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const [reason, setReason] = useState('');
  const [release, setRelease] = useState(true);
  const [checked, setChecked] = useState(false);
  const [owner] = useState(() => Symbol('score-grid'));
  const mutation = useSdkMutation<{ recordedCount: number }>();
  const [category, setCategory] = useState('');
  const items = pointsWork(work, category);
  const shown = items.slice(start, start + COLUMNS);
  const results = useSdkQuery(
    `${scopeKey}:gradebook-grid:${classId}:${version}:${shown.map((item) => item.id).join()}`,
    async (signal) => {
      const pages = await Promise.all(
        shown.map((item) =>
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
        ),
      );
      return {
        complete: pages.every((page) => page.complete),
        rows: pages.flatMap((page, index) =>
          page.items.map((row): ScoreRow => ({
            ...row,
            itemId: shown[index]?.id ?? '',
          })),
        ),
      };
    },
  );
  const rows = results.data?.rows ?? [];
  const { changes, errors } = scoreChanges(shown, rows, drafts);
  const dirty = changes.length > 0 || Object.keys(errors).length > 0;
  const corrects = changes.some((change) => change.expectedHead > 0);
  const problem = Object.keys(errors).length
    ? 'Correct the highlighted scores.'
    : corrects && !reason.trim()
      ? 'Give a reason for changing a recorded score.'
      : changes.length > 200
        ? 'Save up to 200 scores at a time.'
        : null;
  useUnsavedChangesRegistration(owner, dirty);

  const learners = [
    ...new Map(
      rows.map((row) => [
        row.classEnrollmentId,
        {
          id: row.classEnrollmentId,
          label: `${row.givenName} ${row.familyName}`,
        },
      ]),
    ).values(),
  ].sort((a, b) => a.label.localeCompare(b.label));
  const records: Record<
    string,
    Record<string, ReturnType<typeof scoreCell>>
  > = {};
  for (const row of rows) {
    const key = scoreKey(row.classEnrollmentId, row.itemId);
    (records[row.classEnrollmentId] ??= {})[row.itemId] = scoreCell(
      shown.find(({ id }) => id === row.itemId),
      row,
      drafts[key],
      errors[key],
    );
  }
  for (const grade of grades)
    (records[grade.classEnrollmentId] ??= {})[CURRENT] = {
      value: '',
      displayLabel: currentGradeLabel(grade),
      state: 'recorded',
    };
  // Someone who was not assigned the work has no result to enter for it.
  for (const learner of learners)
    for (const item of shown)
      (records[learner.id] ??= {})[item.id] ??= {
        value: '',
        displayLabel: 'Not assigned',
        state: 'not-recorded',
      };

  function edited(change: () => void) {
    change();
    mutation.reset();
  }

  async function save() {
    setChecked(true);
    if (problem || !changes.length || mutation.pending) return;
    await mutation.execute(
      async (idempotencyKey) =>
        unwrap(
          await client.POST(scoresPath, {
            headers,
            params: { path: { classId } },
            body: {
              scores: changes,
              ...(corrects ? { reason: reason.trim() } : {}),
              release,
              idempotencyKey,
            },
          }),
        ),
      {
        onAccepted: () => {
          setDrafts({});
          setReason('');
          setChecked(false);
        },
        refresh: [results.refetch, ...refresh],
      },
    );
  }

  return (
    <Panel
      title="Scores"
      description="Type points for the whole class and save them together. Work handed in through Becomuna is scored from its submission and assessments from their results. Missing or excused results are changed under Graded work."
    >
      <Stack>
        {categories.length ? (
          <Field label="Show work in">
            <Select
              value={category}
              disabled={dirty || mutation.pending}
              onChange={(event) => {
                setCategory(event.target.value);
                setStart(0);
              }}
            >
              <option value="">All categories</option>
              {categories.map(({ key, name }) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        {!items.length ? (
          <EmptyState title="No work in this category" />
        ) : results.error instanceof Error ? (
          <Notice tone="danger">{results.error.message}</Notice>
        ) : !results.data ? (
          <p>Loading scores.</p>
        ) : learners.length ? (
          <ClassScoreMatrix
            label="Class scores"
            keyboardNavigation
            learners={learners}
            activities={[
              { id: CURRENT, label: 'Current grade' },
              ...shown.map((item) => ({
                id: item.id,
                label: item.title,
                ...(item.maxPoints ? { max: Number(item.maxPoints) } : {}),
                detail: [
                  item.maxPoints ? `Out of ${gradeNumber(item.maxPoints)}` : '',
                  categories.find(({ key }) => key === item.gradeCategory)
                    ?.name ?? '',
                  item.countsAt ? formatDate(item.countsAt) : '',
                ]
                  .filter(Boolean)
                  .join(' · '),
              })),
            ]}
            records={records}
            disabled={mutation.pending}
            onChange={(learnerId, itemId, value) =>
              edited(() =>
                setDrafts((previous) => ({
                  ...previous,
                  [scoreKey(learnerId, itemId)]: value,
                })),
              )
            }
          />
        ) : (
          <EmptyState title="No learners to grade" />
        )}
        {results.data && !results.data.complete ? (
          <Notice tone="attention">More learners may exist.</Notice>
        ) : null}
        {items.length > COLUMNS ? (
          <ActionFooter layout="form">
            <Button
              type="button"
              variant="outline"
              disabled={start === 0 || dirty || mutation.pending}
              onClick={() => setStart(Math.max(0, start - COLUMNS))}
            >
              Newer work
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={
                start + COLUMNS >= items.length || dirty || mutation.pending
              }
              onClick={() => setStart(start + COLUMNS)}
            >
              Older work
            </Button>
          </ActionFooter>
        ) : null}
        {corrects ? (
          <Field
            label="Reason for changing recorded scores"
            required
            description="Kept in the grade history of each changed score."
          >
            <Input
              value={reason}
              disabled={mutation.pending}
              onChange={(event) => edited(() => setReason(event.target.value))}
            />
          </Field>
        ) : null}
        <Field label="Show learners these scores now">
          <Checkbox
            checked={release}
            disabled={mutation.pending}
            onChange={(event) => edited(() => setRelease(event.target.checked))}
          />
        </Field>
        {dirty && !mutation.pending ? <UnsavedChangesNotice /> : null}
        {checked && problem ? <Notice tone="danger">{problem}</Notice> : null}
        <MutationNotice
          error={mutation.error}
          refreshError={mutation.refreshError}
          accepted={
            mutation.accepted ? <strong>Scores saved.</strong> : undefined
          }
        />
        <ActionFooter layout="form">
          <Button
            type="button"
            disabled={!dirty || mutation.pending}
            onClick={() => void save()}
          >
            Save scores
          </Button>
        </ActionFooter>
      </Stack>
    </Panel>
  );
}
