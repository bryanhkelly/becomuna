import type { paths } from '@becomuna/sdk';

type ClassRoomMeasuresRead =
  paths['/api/v1/classes/{classId}/room-measures']['get']['responses'][200]['content']['application/json'];
type Measures = ClassRoomMeasuresRead['overall'];

function share(part: number, whole: number): string {
  return `${String(Math.round((100 * part) / whole))}% (${String(part)} of ${String(whole)})`;
}

/** Attendance, answers and the average grade in words. */
export function measureText(
  measures: Measures,
  gradesShown: boolean,
): string[] {
  const unmarked = measures.expected - measures.marked;
  return [
    measures.marked
      ? `Attended: ${share(measures.present, measures.marked)}`
      : 'Attended: no attendance recorded',
    ...(unmarked > 0 && measures.marked
      ? [`${String(unmarked)} without attendance recorded`]
      : []),
    measures.asked
      ? `Questions answered by those present: ${share(measures.answered, measures.asked)}`
      : 'No questions were asked',
    ...(gradesShown
      ? [
          measures.averagePercent === null
            ? 'Average grade so far: none you can open'
            : `Average grade so far: ${String(measures.averagePercent)}% (${String(measures.graded)} of ${String(measures.learners)} learners)`,
        ]
      : []),
  ];
}
