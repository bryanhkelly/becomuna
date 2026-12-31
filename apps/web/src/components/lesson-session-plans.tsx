import { Panel, RecordList, RecordRow } from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { deliveryModes } from '../lib/curriculum-plan-import.js';
import { readableCode } from '../lib/person-record.js';

type LessonContent =
  paths['/api/v1/curriculum/versions/{courseVersionId}/lessons']['get']['responses'][200]['content']['application/json'];

/** How the plan spreads the lessons over sessions, for each way to teach it. */
export function SessionPlans({ content }: { content: LessonContent }) {
  const titles = new Map(
    content.items.map((lesson) => [lesson.lessonId, lesson.title]),
  );
  return content.deliveryPlans
    .filter((delivery) => delivery.sessions.length > 0)
    .map((delivery, index) => (
      <Panel
        key={index}
        title={`Session plan: ${deliveryModes[delivery.mode] ?? readableCode(delivery.mode)}`}
      >
        <RecordList label="Sessions">
          {delivery.sessions.map((session, position) => (
            <RecordRow
              key={position}
              title={session.title}
              detail={[
                `${session.minutes} minutes`,
                ...session.lessonIds.flatMap((id) => titles.get(id) ?? []),
              ].join(' · ')}
            />
          ))}
        </RecordList>
      </Panel>
    ));
}
