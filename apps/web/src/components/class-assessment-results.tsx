import { Button, Panel, RecordFacts, Stack } from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import {
  answerText,
  assessmentQuestion,
  pointsText,
} from '../lib/assessment-question.js';
import { purposeLabels } from '../lib/assessment-labels.js';
import { formatDateTime } from '../lib/format.js';
import { gradeNumber } from '../lib/grading.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { CollectionState } from './collection-state.js';

const path = '/api/v1/classes/{classId}/my-assessment-results';
export type AssessmentResult =
  paths[typeof path]['get']['responses'][200]['content']['application/json']['items'][number];

/** One released result: each question, what was answered, and why. */
export function AssessmentResultView({
  result,
  language,
}: {
  result: AssessmentResult;
  language: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section>
      <h4 lang={language}>{result.title}</h4>
      <p>
        {`${gradeNumber(result.points)} of ${pointsText(result.maxPoints)}. ${purposeLabels[result.purpose]}. Released ${formatDateTime(result.releasedAt)}.`}
      </p>
      <Button
        type="button"
        variant="outline"
        aria-expanded={open}
        aria-label={`${open ? 'Hide' : 'Show'} questions of ${result.title}`}
        onClick={() => setOpen(!open)}
      >
        {open ? 'Hide questions' : 'Show questions'}
      </Button>
      {open ? (
        <ol>
          {result.questions.map((item) => {
            const question = assessmentQuestion({
              id: String(item.position),
              position: item.position,
              prompt: item.prompt,
            });
            return (
              <li key={item.position}>
                <p className="prompt-block" lang={language}>
                  {question.title}
                </p>
                <RecordFacts
                  columns={2}
                  items={[
                    {
                      label: 'Your answer',
                      value: answerText(question, item.response),
                    },
                    {
                      label: 'Points',
                      value: `${gradeNumber(item.points)} of ${gradeNumber(item.maxPoints)}`,
                    },
                    ...(item.explanation
                      ? [
                          {
                            label: 'Explanation',
                            value: (
                              <span lang={language}>{item.explanation}</span>
                            ),
                          },
                        ]
                      : []),
                  ]}
                />
              </li>
            );
          })}
        </ol>
      ) : null}
    </section>
  );
}

/** Where a learner's results in a class are kept, so a submission can ask for
 * them again. */
export const assessmentResultsKey = (scopeKey: string, classId: string) =>
  `${scopeKey}:class:${classId}:assessment-results`;

/** The learner's own results: practice scores, and what was released. */
export function AssessmentResults({
  classId,
  language,
}: {
  classId: string;
  language: string | undefined;
}) {
  const { client, headers, scopeKey } = useScopedSdk();
  const results = useSdkQuery(
    assessmentResultsKey(scopeKey, classId),
    async (signal) => ({
      items: unwrap(
        await client.GET(path, {
          headers,
          signal,
          params: { path: { classId } },
        }),
      ).items,
      complete: true,
    }),
  );
  return (
    <Panel
      title="Results"
      description="Practice quizzes with fixed answers show your score as soon as you submit. Your teacher releases the others."
    >
      <CollectionState
        query={results}
        itemCount={results.data?.items.length ?? 0}
        loadingLabel="Loading results."
        emptyLabel="No results yet"
        emptyDescription="A practice score appears here when you submit, and a graded one when your teacher releases it."
        incompleteLabel="More results may exist."
      >
        <Stack>
          {results.data?.items.map((result) => (
            <AssessmentResultView
              key={result.attemptId}
              result={result}
              language={language}
            />
          ))}
        </Stack>
      </CollectionState>
    </Panel>
  );
}
