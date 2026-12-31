/** Where an activity sits. A unit of one lesson often has the lesson's name,
 * which is said once. */
export function lessonPlace({
  unitTitle,
  lessonTitle,
}: {
  unitTitle: string;
  lessonTitle: string;
}): string {
  return unitTitle === lessonTitle
    ? lessonTitle
    : `${unitTitle} / ${lessonTitle}`;
}
