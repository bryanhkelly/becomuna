import {
  Button,
  DirectoryTable,
  EmptyState,
  Field,
  Inline,
  Input,
  Notice,
  Panel,
  QueryState,
  RecordList,
  RecordRow,
  Select,
  Stack,
  type DirectoryColumn,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { queryView } from '../lib/page-state.js';
import { useOptionalSdkQuery, useSdkQuery } from '../lib/query.js';
import {
  gradeName,
  likelyChoice,
  rolloverActions,
  rolloverPlan,
  rolloverProblem,
  undoProblems,
  type RolloverAction,
  type RolloverChoice,
  type RolloverStudent,
} from '../lib/school-rollover.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useCommandConfirmation } from './command-confirmation.js';
import { LearnerName } from './learner-name.js';

interface Year {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
  state: string;
}
type Choices = Record<string, RolloverChoice>;

/** Moves whole grades to the next school year, with a preview and an undo. */
export function YearRollover({
  operationId,
  years,
}: {
  operationId: string;
  years: readonly Year[];
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const confirmation = useCommandConfirmation();
  const ordered = [...years].sort((a, b) =>
    a.startsOn.localeCompare(b.startsOn),
  );
  const current = ordered.findLast((year) => year.state === 'active');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const fromYear = ordered.find((year) => year.id === from) ?? current;
  const later = ordered.filter(
    (year) =>
      fromYear && year.startsOn > fromYear.endsOn && year.state !== 'closed',
  );
  const toYear = later.find((year) => year.id === to) ?? later[0];
  const past = useSdkQuery(
    `${scopeKey}:school-rollovers:${operationId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/school-year-rollovers', {
          headers,
          signal,
          params: { query: { operationId } },
        }),
      ),
  );
  const preview = useOptionalSdkQuery(
    Boolean(fromYear && toYear),
    `${scopeKey}:school-rollover:${operationId}:${fromYear?.id ?? ''}:${toYear?.id ?? ''}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/school-year-rollovers/preview', {
          headers,
          signal,
          params: {
            query: {
              operationId,
              fromYearId: fromYear?.id ?? '',
              toYearId: toYear?.id ?? '',
            },
          },
        }),
      ),
  );
  const refresh = [preview.refetch, past.refetch];
  return (
    <Panel
      title="Year-end rollover"
      description="Move students to next year's grades. Nothing changes until you confirm, and you can undo it until the new year has attendance."
    >
      <Stack>
        <div className="form-grid">
          <Field label="Year that is ending">
            <Select
              value={fromYear?.id ?? ''}
              onChange={(event) => setFrom(event.target.value)}
            >
              {fromYear ? null : <option value="">Choose a year</option>}
              {ordered.map((year) => (
                <option key={year.id} value={year.id}>
                  {year.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Next year">
            <Select
              value={toYear?.id ?? ''}
              disabled={!later.length}
              onChange={(event) => setTo(event.target.value)}
            >
              {later.length ? null : <option value="">None yet</option>}
              {later.map((year) => (
                <option key={year.id} value={year.id}>
                  {year.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {fromYear && !toYear ? (
          <Notice tone="info">
            {`Create the school year after ${fromYear.name} first.`}
          </Notice>
        ) : null}
        {fromYear && toYear ? (
          <QueryState
            state={queryView(preview, 'Loading students.')}
            onRetry={() => void preview.refetch()}
          >
            <RolloverPlan
              key={`${fromYear.id}:${toYear.id}`}
              students={preview.data?.items ?? []}
              toYear={toYear.name}
              onConfirm={(entries, summary) =>
                confirmation.open({
                  title: `Roll over ${entries.length} ${entries.length === 1 ? 'student' : 'students'} to ${toYear.name}?`,
                  description: summary,
                  confirmLabel: 'Roll over',
                  accepted: 'Students were rolled over.',
                  refresh,
                  run: async (idempotencyKey) =>
                    unwrap(
                      await client.POST('/api/v1/school-year-rollovers', {
                        headers,
                        body: {
                          operationId,
                          fromYearId: fromYear.id,
                          toYearId: toYear.id,
                          entries,
                          idempotencyKey,
                        },
                      }),
                    ),
                })
              }
            />
          </QueryState>
        ) : null}
        {confirmation.element}
        <RecordList
          label="Past rollovers"
          headingLevel="h3"
          presentation="plain"
          empty="No rollovers yet."
        >
          {(past.data?.items ?? []).map((item) => (
            <RecordRow
              key={item.rolloverId}
              title={`${item.fromYear} to ${item.toYear}`}
              context={`${formatDateTime(item.recordedAt)}, ${item.recordedByName}`}
              detail={`${item.promoted} promoted, ${item.retained} kept in the same grade, ${item.graduated} graduated.${item.undoProblem ? ` ${undoProblems[item.undoProblem]}` : ''}`}
              {...(item.undoProblem
                ? {}
                : {
                    actions: (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`Undo ${item.fromYear} to ${item.toYear}`}
                        onClick={() =>
                          confirmation.open({
                            title: `Undo ${item.fromYear} to ${item.toYear}?`,
                            description:
                              'Every student in it goes back to the grade and enrollment they had.',
                            confirmLabel: 'Undo rollover',
                            destructive: true,
                            accepted: 'The rollover was undone.',
                            refresh,
                            run: async () =>
                              unwrap(
                                await client.POST(
                                  '/api/v1/school-year-rollovers/{rolloverId}/undo',
                                  {
                                    headers,
                                    params: {
                                      path: { rolloverId: item.rolloverId },
                                    },
                                  },
                                ),
                              ),
                          })
                        }
                      >
                        Undo
                      </Button>
                    ),
                  })}
            />
          ))}
        </RecordList>
      </Stack>
    </Panel>
  );
}

function RolloverPlan({
  students,
  toYear,
  onConfirm,
}: {
  students: readonly RolloverStudent[];
  toYear: string;
  onConfirm: (
    entries: ReturnType<typeof rolloverPlan>['entries'],
    summary: string,
  ) => void;
}) {
  const [grades, setGrades] = useState<Choices>({});
  const [own, setOwn] = useState<Choices>({});
  const [open, setOpen] = useState('');
  const waiting = students.filter((student) => !student.alreadyPlaced);
  const placed = students.length - waiting.length;
  const levels = [
    ...new Set(waiting.map((student) => student.gradeLevel)),
  ].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const gradeChoice = (grade: string) => grades[grade] ?? likelyChoice(grade);
  const plan = rolloverPlan(students, grades, own);
  const unapproved = waiting.filter(
    (student) =>
      !student.graduationApproved &&
      (own[student.enrollmentId] ?? gradeChoice(student.gradeLevel)).action ===
        'graduate',
  ).length;
  const shown = waiting.filter((student) => student.gradeLevel === open);
  const gradeColumns: DirectoryColumn<string>[] = [
    { id: 'grade', title: 'Grade now', render: (grade) => grade },
    {
      id: 'students',
      title: 'Students',
      align: 'end',
      render: (grade) =>
        waiting.filter((student) => student.gradeLevel === grade).length,
    },
    {
      id: 'choice',
      title: `In ${toYear}`,
      render: (grade) => (
        <ChoiceControl
          name={gradeName(grade)}
          choice={gradeChoice(grade)}
          onChange={(choice) => setGrades({ ...grades, [grade]: choice })}
        />
      ),
    },
  ];
  const studentColumns: DirectoryColumn<RolloverStudent>[] = [
    {
      id: 'student',
      title: 'Student',
      render: (student) => (
        <LearnerName id={student.learnerId} name={nameOf(student)} />
      ),
    },
    {
      id: 'number',
      title: 'Number',
      render: (student) => student.studentNumber,
    },
    {
      id: 'choice',
      title: `In ${toYear}`,
      render: (student) => (
        <ChoiceControl
          name={nameOf(student)}
          choice={own[student.enrollmentId] ?? gradeChoice(student.gradeLevel)}
          onChange={(choice) =>
            setOwn({ ...own, [student.enrollmentId]: choice })
          }
        />
      ),
    },
    {
      id: 'problem',
      title: 'To fix',
      render: (student) =>
        rolloverProblem(
          student,
          own[student.enrollmentId] ?? gradeChoice(student.gradeLevel),
        ) ?? '—',
    },
  ];
  if (!waiting.length)
    return (
      <EmptyState
        title="No students to roll over"
        description={
          placed
            ? `Everyone already has a grade for ${toYear}.`
            : 'No enrolled student has a grade in this year.'
        }
      />
    );
  const summary = `${plan.totals.promote} promoted, ${plan.totals.retain} kept in the same grade, ${plan.totals.graduate} graduated and ${plan.totals.leave} left out.`;
  return (
    <Stack>
      {placed ? (
        <Notice tone="info">
          {`${placed} already ${placed === 1 ? 'has' : 'have'} a grade for ${toYear} and will not change.`}
        </Notice>
      ) : null}
      <DirectoryTable
        label="Grades to roll over"
        caption="What each grade does. Open a grade to choose for one student."
        rows={levels}
        columns={gradeColumns}
        rowKey={(grade) => grade}
        rowLabel={gradeName}
        rowActions={[
          {
            id: 'students',
            label: (grade: string) => `Students in ${gradeName(grade)}`,
            allowed: () => true,
            onClick: (grade: string) => setOpen(open === grade ? '' : grade),
          },
        ]}
      />
      {shown.length ? (
        <DirectoryTable
          label={`Students in ${gradeName(open)}`}
          caption={`Choices here replace the choice for ${gradeName(open)}.`}
          rows={shown}
          columns={studentColumns}
          rowKey={(student) => student.enrollmentId}
        />
      ) : null}
      <p>{summary}</p>
      {plan.totals.graduate ? (
        <Notice tone={unapproved ? 'attention' : 'info'}>
          Graduating ends a student’s enrollment as completed, once this year’s
          last day has come. It does not issue a diploma.
          {unapproved
            ? ` ${unapproved} of them ${unapproved === 1 ? 'has' : 'have'} no approved graduation decision.`
            : ''}
        </Notice>
      ) : null}
      {plan.problems.length ? (
        <Notice tone="danger">
          {`${plan.problems.length} ${plan.problems.length === 1 ? 'student needs' : 'students need'} a change first. ${plan.problems
            .slice(0, 5)
            .map(({ student, problem }) => `${nameOf(student)}: ${problem}`)
            .join(' ')}`}
        </Notice>
      ) : null}
      <Inline>
        <Button
          type="button"
          disabled={!plan.entries.length || plan.problems.length > 0}
          onClick={() => onConfirm(plan.entries, summary)}
        >
          Review and roll over
        </Button>
      </Inline>
    </Stack>
  );
}

const nameOf = (student: RolloverStudent) =>
  `${student.givenName} ${student.familyName}`;

function ChoiceControl({
  name,
  choice,
  onChange,
}: {
  name: string;
  choice: RolloverChoice;
  onChange: (choice: RolloverChoice) => void;
}) {
  return (
    <Inline>
      <Select
        aria-label={`What ${name} does`}
        value={choice.action}
        onChange={(event) =>
          onChange({ ...choice, action: event.target.value as RolloverAction })
        }
      >
        {Object.entries(rolloverActions).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </Select>
      {choice.action === 'promote' ? (
        <Input
          aria-label={`Next grade for ${name}`}
          value={choice.to}
          maxLength={40}
          onChange={(event) => onChange({ ...choice, to: event.target.value })}
        />
      ) : null}
    </Inline>
  );
}
