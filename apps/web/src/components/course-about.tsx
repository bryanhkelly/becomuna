import { Panel, RecordFacts } from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { durationText } from './lesson-session-plans.js';

type Course =
  paths['/api/v1/curriculum/versions/{courseVersionId}/lessons']['get']['responses'][200]['content']['application/json']['course'];

/** "es" reads "Spanish"; a tag no name is known for stays as it is. */
function languageName(tag: string): string {
  try {
    return new Intl.DisplayNames('en', { type: 'language' }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}

/** Whom a course is for and what it asks of a learner. */
export function CourseAbout({ course }: { course: Course }) {
  return (
    <Panel
      title="About this course"
      {...(course.description ? { description: course.description } : {})}
    >
      <RecordFacts
        columns={2}
        items={[
          { label: 'Language', value: languageName(course.language) },
          ...(course.audience
            ? [{ label: 'For', value: course.audience }]
            : []),
          ...(course.prerequisites
            ? [{ label: 'What to know first', value: course.prerequisites }]
            : []),
          ...(course.minutes
            ? [{ label: 'Estimated time', value: durationText(course.minutes) }]
            : []),
          ...(course.recommendedCredits
            ? [
                {
                  label: 'Recommended credit',
                  value: course.recommendedCredits,
                },
              ]
            : []),
          ...(course.aiAssisted === null
            ? []
            : [
                {
                  label: 'Written with AI',
                  value: course.aiAssisted ? 'Yes' : 'No',
                },
              ]),
        ]}
      />
    </Panel>
  );
}
