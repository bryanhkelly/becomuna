import { Notice, Panel, RecordFacts, Stack } from '@becomuna/brentwood';
import {
  gradeBandsText,
  gradeNumber,
  gradingSettingsText,
} from '../lib/grading.js';
import {
  plannedWorkText,
  useCoursePlannedWork,
  type CoursePlannedWork,
} from '../lib/planned-work.js';

type Lesson = CoursePlannedWork['lessons'][number];

function Question({
  asked,
}: {
  asked: Lesson['assessments'][number]['questions'][number];
}) {
  return (
    <li>
      <p className="prompt-block">{asked.prompt}</p>
      {asked.instructions ? <p>{asked.instructions}</p> : null}
      <RecordFacts
        columns={2}
        items={[
          ...(asked.options.length
            ? [{ label: 'Choices', value: asked.options.join(', ') }]
            : []),
          { label: 'Answer', value: asked.answers.join(', ') },
          { label: 'Points', value: gradeNumber(asked.points) },
          ...(asked.criteria
            ? [{ label: 'How to score it', value: asked.criteria }]
            : []),
          ...(asked.explanation
            ? [
                {
                  label: 'Explanation, shown with a released result',
                  value: asked.explanation,
                },
              ]
            : []),
          ...(asked.objectives.length
            ? [
                {
                  label: 'Checks objectives',
                  value: asked.objectives.join(', '),
                },
              ]
            : []),
        ]}
      />
    </li>
  );
}

/** The quizzes, assignments and grading a course plans, for its authors. */
export function CoursePlannedWorkPanels({
  courseVersionId,
}: {
  courseVersionId: string;
}) {
  const query = useCoursePlannedWork(courseVersionId);
  if (query.error instanceof Error)
    return <Notice tone="danger">{query.error.message}</Notice>;
  const work = query.data;
  if (!work) return null;
  const { grading, lessons } = work;
  return (
    <>
      {grading ? (
        <Panel
          title="Planned grading"
          description="Each class starts its grading rules from these."
        >
          <RecordFacts
            columns={2}
            items={[
              { label: 'Rules', value: gradingSettingsText(grading.settings) },
              {
                label: 'Grades and their lowest percentage',
                value:
                  gradeBandsText(grading.bands).replaceAll('\n', ' · ') ||
                  'Not planned',
              },
            ]}
          />
        </Panel>
      ) : null}
      {lessons.map((lesson) => (
        <Panel
          key={lesson.lessonId}
          title={`Planned work: ${lesson.title}`}
          description="Authors and scorers read the answers. Learners never receive them."
        >
          <Stack>
            {lesson.assessments.map((item, index) => (
              <section key={`assessment-${index}`}>
                <h4>{item.title}</h4>
                <p>
                  {plannedWorkText(
                    { ...item, questionCount: item.questions.length },
                    grading,
                  )}
                </p>
                <ol>
                  {item.questions.map((asked, position) => (
                    <Question key={position} asked={asked} />
                  ))}
                </ol>
              </section>
            ))}
            {lesson.assignments.map((item, index) => (
              <section key={`assignment-${index}`}>
                <h4>{item.title}</h4>
                <p>{plannedWorkText(item, grading)}</p>
                <p className="prompt-block">{item.instructions}</p>
                {item.rubric.length ? (
                  <RecordFacts
                    columns={2}
                    items={item.rubric.map((criterion, position) => ({
                      id: String(position),
                      label: `${criterion.title} (${gradeNumber(criterion.points)})`,
                      value: criterion.description ?? 'No description',
                    }))}
                  />
                ) : null}
              </section>
            ))}
          </Stack>
        </Panel>
      ))}
    </>
  );
}
