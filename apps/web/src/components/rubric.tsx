import {
  DirectoryTable,
  Field,
  FormSection,
  Grid,
  Input,
  Notice,
  Panel,
  RepeatingFields,
  RubricScoreFields,
  Select,
  Stack,
  Textarea,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { gradeNumber } from '../lib/grading.js';
import { formText } from '../lib/operation-draft.js';
import {
  addPoints,
  criterionDrafts,
  rubricBody,
  rubricProblem,
  scoreProblems,
  type CriterionDraft,
  type CriterionScore,
  type RubricCriterion,
  type ScoreDraft,
} from '../lib/rubrics.js';
import { useClassRubrics, type useLearnerRubrics } from '../lib/use-rubrics.js';
import { OtherClassField } from './reuse-assignment.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm } from './operation-form.js';

const MOST_CRITERIA = 20;

export interface WorkRubric {
  itemId: string;
  title: string;
  criteria: RubricCriterion[];
}

/** A score and an optional comment for every criterion. */
export function RubricScoring({
  criteria,
  drafts,
  disabled = false,
  onChange,
}: {
  criteria: readonly RubricCriterion[];
  drafts: readonly ScoreDraft[];
  disabled?: boolean;
  onChange: (drafts: ScoreDraft[]) => void;
}) {
  const change = (id: string, part: Partial<ScoreDraft>) =>
    onChange(
      drafts.map((draft) =>
        draft.criterionId === id ? { ...draft, ...part } : draft,
      ),
    );
  const problems = scoreProblems(criteria, drafts);
  return (
    <Stack>
      <RubricScoreFields
        criteria={criteria.map(({ id, title, description, points }) => ({
          id,
          label: title,
          maxPoints: Number(points),
          ...(description ? { description } : {}),
        }))}
        values={Object.fromEntries(
          drafts.map(({ criterionId, points }) => [criterionId, points]),
        )}
        // A blank score is only wrong once the grade is sent.
        errors={Object.fromEntries(
          Object.entries(problems).filter(
            ([id]) =>
              drafts.find(({ criterionId }) => criterionId === id)?.points,
          ),
        )}
        onChange={(id, points) => change(id, { points })}
        total={addPoints(drafts.map(({ points }) => points))}
        pointsPossible={addPoints(criteria.map(({ points }) => points))}
        disabled={disabled}
      />
      <FormSection title="Comments on the criteria" disabled={disabled}>
        <Grid columns={2}>
          {criteria.map(({ id, title }) => (
            <Field key={id} label={`Comment on ${title}`}>
              <Input
                value={
                  drafts.find(({ criterionId }) => criterionId === id)
                    ?.feedback ?? ''
                }
                maxLength={2000}
                disabled={disabled}
                onChange={(event) =>
                  change(id, { feedback: event.target.value })
                }
              />
            </Field>
          ))}
        </Grid>
      </FormSection>
    </Stack>
  );
}

function CriteriaEditor({
  classId,
  id,
  drafts,
  maxPoints,
  others,
  disabled,
  onChange,
}: {
  classId: string;
  id: string;
  drafts: readonly CriterionDraft[];
  maxPoints: string;
  others: readonly WorkRubric[];
  disabled: boolean;
  onChange: (drafts: CriterionDraft[]) => void;
}) {
  const change = (draft: CriterionDraft, part: Partial<CriterionDraft>) =>
    onChange(
      drafts.map((row) => (row.id === draft.id ? { ...row, ...part } : row)),
    );
  const total = addPoints(drafts.map(({ points }) => points));
  const [otherClass, setOtherClass] = useState('');
  const elsewhere = useClassRubrics(otherClass, otherClass !== '');
  const sources = otherClass ? (elsewhere.data?.items ?? []) : others;
  return (
    <div id={id}>
      <Stack>
        <OtherClassField
          classId={classId}
          value={otherClass}
          disabled={disabled}
          description="To copy criteria from work there."
          onChange={setOtherClass}
        />
        {otherClass && elsewhere.error != null ? (
          <Notice tone="attention">
            The criteria of that class could not be loaded.
          </Notice>
        ) : null}
        {otherClass && elsewhere.data && !sources.length ? (
          <Notice tone="info">No work in that class has criteria.</Notice>
        ) : null}
        {sources.length ? (
          <Field
            label="Copy criteria from"
            description="Replaces the criteria below. The other work keeps its own."
          >
            <Select
              value=""
              disabled={disabled}
              onChange={(event) => {
                const source = sources.find(
                  ({ itemId }) => itemId === event.target.value,
                );
                if (source) onChange(criterionDrafts(source.criteria));
              }}
            >
              <option value="">Choose other work</option>
              {sources.map((other) => (
                <option key={other.itemId} value={other.itemId}>
                  {other.title}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <RepeatingFields
          label="Criteria"
          items={drafts}
          addLabel="Add criterion"
          maxItems={MOST_CRITERIA}
          disabled={disabled}
          onAdd={() =>
            onChange([
              ...drafts,
              {
                id: crypto.randomUUID(),
                title: '',
                description: '',
                points: '',
              },
            ])
          }
          onRemove={(removed) =>
            onChange(drafts.filter((draft) => draft.id !== removed))
          }
          renderItem={(draft, index) => (
            <Stack>
              <Grid columns={2}>
                <Field label={`Criterion ${index + 1} name`} required>
                  <Input
                    value={draft.title}
                    maxLength={200}
                    disabled={disabled}
                    onChange={(event) =>
                      change(draft, { title: event.target.value })
                    }
                  />
                </Field>
                <Field label={`Criterion ${index + 1} points`} required>
                  <Input
                    inputMode="decimal"
                    value={draft.points}
                    disabled={disabled}
                    onChange={(event) =>
                      change(draft, { points: event.target.value })
                    }
                  />
                </Field>
              </Grid>
              <Field
                label={`Criterion ${index + 1} description`}
                description="What earns full points, and what earns some."
              >
                <Textarea
                  value={draft.description}
                  maxLength={2000}
                  disabled={disabled}
                  onChange={(event) =>
                    change(draft, { description: event.target.value })
                  }
                />
              </Field>
            </Stack>
          )}
        />
        {drafts.length ? (
          <Notice tone={total === Number(maxPoints) ? 'success' : 'attention'}>
            Criteria add up to {total} of {gradeNumber(maxPoints)} points.
          </Notice>
        ) : null}
      </Stack>
    </div>
  );
}

/** The criteria one piece of work is scored on. */
export function RubricEditor({
  classId,
  item,
  rubric,
  others,
  refresh,
}: {
  classId: string;
  item: { id: string; title: string; maxPoints: string };
  rubric: WorkRubric | undefined;
  others: readonly WorkRubric[];
  refresh: readonly (() => Promise<void>)[];
}) {
  const { client, headers } = useScopedSdk();
  const draftsOf = (value: unknown) =>
    (Array.isArray(value) ? value : []) as readonly CriterionDraft[];
  return (
    <Panel
      title={`Rubric: ${item.title}`}
      description="Learners see the criteria with the work. Scores already given keep the criteria they were given on. Remove every criterion to grade by points alone."
    >
      <OperationForm
        fields={[
          {
            name: 'criteria',
            label: 'What this work is scored on',
            wide: true,
            initialValue: criterionDrafts(rubric?.criteria),
            validate: (value) => rubricProblem(draftsOf(value), item.maxPoints),
            renderControl: ({ id, value, onChange, disabled }) => (
              <CriteriaEditor
                classId={classId}
                id={id}
                drafts={draftsOf(value)}
                maxPoints={item.maxPoints}
                others={others}
                disabled={disabled}
                onChange={onChange}
              />
            ),
          },
        ]}
        submitLabel="Save rubric"
        successLabel="Rubric saved."
        renderResult={() => null}
        refresh={refresh}
        onSubmit={async (values) =>
          unwrap(
            await client.PUT(
              '/api/v1/classes/{classId}/gradebook-items/{itemId}/rubric',
              {
                headers,
                params: { path: { classId, itemId: item.id } },
                body: {
                  criteria: rubricBody(draftsOf(values['criteria'])),
                  idempotencyKey: formText(values['idempotencyKey']),
                },
              },
            ),
          )
        }
      />
    </Panel>
  );
}

/** Criteria as a learner or guardian reads them, with scores once released. */
export function RubricTable({
  title,
  criteria,
  scores,
}: {
  title: string;
  criteria: readonly RubricCriterion[];
  scores: readonly CriterionScore[] | null;
}) {
  const scoreOf = (row: RubricCriterion) =>
    scores?.find(({ criterionId }) => criterionId === row.id);
  const columns: DirectoryColumn<RubricCriterion>[] = [
    { id: 'title', title: 'Criterion', render: (row) => row.title },
    {
      id: 'description',
      title: 'What earns points',
      render: (row) => row.description ?? 'Not described',
    },
    {
      id: 'points',
      title: 'Points',
      render: (row) => {
        const score = scoreOf(row);
        return score
          ? `${gradeNumber(score.points)} / ${gradeNumber(row.points)}`
          : gradeNumber(row.points);
      },
    },
    ...(scores?.some(({ feedback }) => feedback)
      ? [
          {
            id: 'comment',
            title: 'Comment',
            render: (row: RubricCriterion) => scoreOf(row)?.feedback ?? 'None',
          },
        ]
      : []),
  ];
  return (
    <DirectoryTable
      label={`Rubric for ${title}`}
      caption={scores ? 'Score on each criterion' : 'How this is scored'}
      rows={criteria}
      columns={columns}
      rowKey={(row) => row.id}
    />
  );
}

/** The rubric of one assignment, or why it cannot be shown. */
export function AssignmentRubric({
  assignmentId,
  title,
  rubrics,
}: {
  assignmentId: string;
  title: string;
  rubrics: ReturnType<typeof useLearnerRubrics>;
}) {
  if (rubrics.error)
    return (
      <Notice tone="attention">
        How this work is scored could not be shown. Reload to try again.
      </Notice>
    );
  const rubric = rubrics.data?.items.find(
    (row) => row.assignmentId === assignmentId,
  );
  return rubric ? <RubricTable {...rubric} title={title} /> : null;
}
