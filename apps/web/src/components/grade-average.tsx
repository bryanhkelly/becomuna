import {
  Field,
  Notice,
  Panel,
  QueryState,
  RecordList,
  RecordRow,
  Select,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { useState } from 'react';
import { useAcademicTermOptions } from '../lib/academic-terms.js';
import { unwrap } from '../lib/api.js';
import { formatDate } from '../lib/format.js';
import {
  classTreatment,
  formatGradePoints,
  parseGradePoints,
  repeatOptions,
  standingLabels,
  standingOptions,
  type AcademicStanding,
} from '../lib/grade-average.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm, formText } from './operation-form.js';

const pointsPath = '/api/v1/operations/{operationId}/grade-points' as const;
const creditsPath = '/api/v1/operations/{operationId}/class-credits' as const;
const studentPath =
  '/api/v1/operations/{operationId}/academic-students/{studentRecordId}' as const;

type GradeAverageResult =
  paths['/api/v1/operations/{operationId}/academic-students/{studentRecordId}/grade-average']['get']['responses'][200]['content']['application/json'];

const startingPoints = 'A, 4\nB, 3\nC, 2\nD, 1\nF, 0\nP\nW\nI';

function numberUpTo(limit: number, label: string) {
  return (value: unknown) => {
    const text = formText(value).trim();
    return /^\d{1,4}(\.\d{1,3})?$/.test(text) && Number(text) <= limit
      ? undefined
      : `Use a number up to ${limit} for ${label}.`;
  };
}

/** What each grade is worth in a program, for staff who issue records. */
export function GradePointsPanel({ operationId }: { operationId: string }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const params = { path: { operationId } };
  const query = useSdkQuery(
    `${scopeKey}:grade-points:${operationId}`,
    async (signal) =>
      unwrap(await client.GET(pointsPath, { headers, signal, params })),
  );
  const published = query.data?.items.find(
    (item) => item.state === 'published',
  );
  return (
    <Panel
      title="Grade point average"
      description="How many points each grade is worth, and the average a student needs for good standing."
    >
      <QueryState
        state={queryView(query, 'Loading grade points.')}
        onRetry={() => void query.refetch()}
      >
        <Stack>
          <p>
            {published
              ? `Version ${published.revision}, published ${formatDate(published.createdAt)}. Publishing again replaces it. Transcripts already issued stay as they are.`
              : 'Nothing is published yet, so students have no grade point average. Check these starting values against your catalog before you publish.'}
          </p>
          <OperationForm
            compact
            draftKey={published?.id ?? 'none'}
            fields={[
              {
                name: 'grades',
                label: 'Grades and points',
                description:
                  'One on each line. "A, 4" is worth 4 points. A grade without a number, such as "P", is left out of the average.',
                type: 'textarea',
                required: true,
                initialValue: published
                  ? formatGradePoints(published.grades)
                  : startingPoints,
                validate: (value) => {
                  const parsed = parseGradePoints(formText(value));
                  return 'error' in parsed ? parsed.error : undefined;
                },
              },
              {
                name: 'repeats',
                label: 'When a student takes a course again',
                type: 'select',
                required: true,
                options: repeatOptions,
                initialValue: published?.repeats ?? 'latest',
              },
              {
                name: 'minimumGpa',
                label: 'Lowest average for good standing',
                required: true,
                initialValue: published?.minimumGpa ?? '2',
                validate: numberUpTo(100, 'the average'),
              },
              {
                name: 'minimumCredits',
                label: 'Credits before a standing is suggested',
                description: 'Use 0 to suggest one from the first grade.',
                required: true,
                initialValue: published?.minimumCredits ?? '0',
                validate: numberUpTo(1000, 'the credits'),
              },
            ]}
            submitLabel="Publish grade points"
            successLabel="Grade points published."
            refresh={[query.refetch]}
            onSubmit={async (values) => {
              const parsed = parseGradePoints(formText(values['grades']));
              if ('error' in parsed) throw new Error(parsed.error);
              const repeats = repeatOptions.find(
                (option) => option.value === values['repeats'],
              )?.value;
              if (!repeats) throw new Error('Choose which attempt counts.');
              return unwrap(
                await client.POST(pointsPath, {
                  headers,
                  params,
                  body: {
                    grades: parsed.items,
                    repeats,
                    minimumGpa: formText(values['minimumGpa']).trim(),
                    minimumCredits: formText(values['minimumCredits']).trim(),
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                }),
              );
            }}
          />
        </Stack>
      </QueryState>
    </Panel>
  );
}

/** What each class counts for in the average, passed or not. */
export function ClassCreditsPanel({ operationId }: { operationId: string }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const [chosen, setChosen] = useState('');
  const query = useSdkQuery(
    `${scopeKey}:class-credits:${operationId}`,
    async (signal) =>
      unwrap(
        await client.GET(creditsPath, {
          headers,
          signal,
          params: { path: { operationId } },
        }),
      ),
  );
  const items = query.data?.items ?? [];
  const missing = items.filter((item) => item.credits === null).length;
  const selected = items.find((item) => item.classId === chosen);
  return (
    <Panel
      title="Class credits"
      description="How many credits each class counts for in the grade point average, whether or not a student passes."
    >
      <QueryState
        state={queryView(query, 'Loading classes.')}
        onRetry={() => void query.refetch()}
      >
        {items.length === 0 ? (
          <p>No one is taking a class for credit yet.</p>
        ) : (
          <Stack>
            <p>
              {missing
                ? `${missing} of ${items.length} classes have no credits set. They are listed first.`
                : 'Every class has its credits set.'}
            </p>
            {query.data?.complete === false ? (
              <Notice tone="attention">
                This program has more classes than are listed here.
              </Notice>
            ) : null}
            <Field label="Class">
              <Select
                value={chosen}
                onChange={(event) => setChosen(event.target.value)}
              >
                <option value="">Select a class</option>
                {items.map((item) => (
                  <option key={item.classId} value={item.classId}>
                    {[
                      item.classTitle,
                      item.startsAt ? formatDate(item.startsAt) : '',
                      item.courseCode ?? '',
                      item.credits === null
                        ? 'no credits set'
                        : `${item.credits} credits`,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </option>
                ))}
              </Select>
            </Field>
            {selected ? (
              <OperationForm
                draftKey={`${selected.classId}:${selected.credits ?? ''}:${selected.courseCode ?? ''}`}
                fields={[
                  {
                    name: 'credits',
                    label: 'Credits',
                    description: 'Use 0 to leave the class out of the average.',
                    required: true,
                    initialValue: selected.credits ?? '',
                    validate: numberUpTo(100, 'the credits'),
                  },
                  {
                    name: 'courseCode',
                    label: 'Course code',
                    description:
                      'Such as BIB 101. Classes with the same code are attempts at the same course.',
                    initialValue: selected.courseCode ?? '',
                  },
                ]}
                submitLabel="Save class credits"
                successLabel="Class credits saved."
                refresh={[query.refetch]}
                onSubmit={async (values) => {
                  const courseCode = formText(values['courseCode']).trim();
                  return unwrap(
                    await client.PUT(`${creditsPath}/{classId}`, {
                      headers,
                      params: {
                        path: { operationId, classId: selected.classId },
                      },
                      body: {
                        credits: formText(values['credits']).trim(),
                        ...(courseCode ? { courseCode } : {}),
                      },
                    }),
                  );
                }}
              />
            ) : null}
          </Stack>
        )}
      </QueryState>
    </Panel>
  );
}

function standingTone(standing: AcademicStanding) {
  return standing === 'good' ? 'success' : 'attention';
}

/** One student's average and standing, with the decision for staff. */
export function GradeAverage({
  operationId,
  studentRecordId,
  canDecide = false,
}: {
  operationId: string;
  studentRecordId: string;
  /** Staff who issue records may record a standing. */
  canDecide?: boolean;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const params = { path: { operationId, studentRecordId } };
  const query = useSdkQuery(
    `${scopeKey}:grade-average:${operationId}:${studentRecordId}`,
    async (signal) =>
      unwrap(
        await client.GET(`${studentPath}/grade-average`, {
          headers,
          signal,
          params,
        }),
      ),
  );
  const { data } = query;
  return (
    <QueryState
      state={queryView(query, 'Loading grade point average.')}
      onRetry={() => void query.refetch()}
    >
      {data ? (
        <Stack>
          <AverageSummary result={data} />
          {data.standings.length ? (
            <RecordList label="Academic standing" presentation="plain">
              {data.standings.map((item) => (
                <RecordRow
                  key={item.id}
                  title={item.termName}
                  context={`${item.corrected ? 'Corrected' : 'Decided'} ${formatDate(item.decidedAt)}${item.gpa ? `, with an average of ${item.gpa}` : ''}`}
                  {...(item.note ? { detail: item.note } : {})}
                  status={
                    <StatusBadge tone={standingTone(item.standing)}>
                      {standingLabels[item.standing]}
                    </StatusBadge>
                  }
                />
              ))}
            </RecordList>
          ) : null}
          {canDecide ? (
            <StandingForm
              operationId={operationId}
              studentRecordId={studentRecordId}
              result={data}
              refresh={query.refetch}
            />
          ) : null}
        </Stack>
      ) : null}
    </QueryState>
  );
}

/** Staff decide a standing. The average only suggests one. */
function StandingForm({
  operationId,
  studentRecordId,
  result,
  refresh,
}: {
  operationId: string;
  studentRecordId: string;
  result: GradeAverageResult;
  refresh: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const terms = useAcademicTermOptions(operationId);
  const recorded = (termId: string) =>
    result.standings.find((item) => item.termId === termId);
  // Older terms with grades or a standing stay open to a decision too.
  const options = [
    ...(terms.data ?? []),
    ...(result.average?.terms ?? []).map((term) => ({
      value: term.termId,
      label: term.name,
    })),
    ...result.standings.map((item) => ({
      value: item.termId,
      label: item.termName,
    })),
  ].filter(
    (option, index, all) =>
      all.findIndex((other) => other.value === option.value) === index,
  );
  return (
    <QueryState
      state={queryView(terms, 'Loading terms.')}
      onRetry={() => void terms.refetch()}
    >
      {options.length ? (
        <Stack>
          {result.suggestedStanding ? (
            <Notice tone="info">
              The average suggests{' '}
              {standingLabels[result.suggestedStanding].toLowerCase()}. Only
              staff see this suggestion.
            </Notice>
          ) : null}
          <OperationForm
            draftKey={result.standings.map((item) => item.id).join()}
            fields={[
              {
                name: 'termId',
                label: 'Term',
                type: 'select',
                required: true,
                options: options.map((option) => ({
                  ...option,
                  label: recorded(option.value)
                    ? `${option.label} (corrects its standing)`
                    : option.label,
                })),
              },
              {
                name: 'standing',
                label: 'Standing',
                type: 'select',
                required: true,
                options: standingOptions,
              },
              {
                name: 'note',
                label: 'Reason',
                description:
                  'Needed unless the student is in good standing. The student and family can read this.',
                type: 'textarea',
                validate: (value, values) => {
                  const note = formText(value).trim();
                  if (note.length > 500)
                    return 'Keep the reason under 500 characters.';
                  return !note &&
                    values['standing'] &&
                    values['standing'] !== 'good'
                    ? 'Say why, so the student and family understand.'
                    : undefined;
                },
              },
            ]}
            submitLabel="Record standing"
            successLabel="Standing recorded."
            refresh={[refresh]}
            onSubmit={async (values) => {
              const termId = formText(values['termId']);
              const note = formText(values['note']).trim();
              const standing = standingOptions.find(
                (option) => option.value === values['standing'],
              )?.value;
              if (!standing) throw new Error('Choose a standing.');
              const prior = recorded(termId);
              return unwrap(
                await client.POST(`${studentPath}/standings`, {
                  headers,
                  params: { path: { operationId, studentRecordId } },
                  body: {
                    termId,
                    standing,
                    ...(note ? { note } : {}),
                    ...(prior ? { priorStandingId: prior.id } : {}),
                    idempotencyKey: formText(values['idempotencyKey']),
                  },
                }),
              );
            }}
          />
        </Stack>
      ) : (
        <p>Set up a term before you record a standing.</p>
      )}
    </QueryState>
  );
}

function AverageSummary({ result }: { result: GradeAverageResult }) {
  const { average, minimumGpa } = result;
  if (!average) return <p>This program does not use grade point averages.</p>;
  return (
    <>
      <p>
        {average.cumulative ? (
          <>
            Grade point average: <strong>{average.cumulative}</strong> over{' '}
            {average.credits} credits.
            {minimumGpa ? ` Good standing needs ${minimumGpa}.` : ''}
          </>
        ) : (
          'No final grade counts toward an average yet.'
        )}
      </p>
      {average.complete ? null : (
        <Notice tone="attention">
          This average is not complete. Some classes below are not counted yet.
        </Notice>
      )}
      {average.terms.some((term) => term.gpa) ? (
        <RecordList label="Average by term" presentation="plain">
          {average.terms
            .filter((term) => term.gpa)
            .map((term) => (
              <RecordRow
                key={term.termId}
                title={term.name}
                context={`${term.gpa ?? ''} over ${term.credits} credits`}
              />
            ))}
        </RecordList>
      ) : null}
      {average.classes.length ? (
        <RecordList label="How each class counts" presentation="plain">
          {average.classes.map((item) => (
            <RecordRow
              key={item.gradeId}
              title={`${item.classTitle}: ${item.grade ?? 'no grade'}`}
              context={[item.termName, classTreatment(item)]
                .filter(Boolean)
                .join('. ')}
            />
          ))}
        </RecordList>
      ) : null}
    </>
  );
}
