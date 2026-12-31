/** Why curriculum cannot be written here: its files belong to one school or
 * program, and none is selected. Nothing when one is. */
export function curriculumSchoolNeeded(
  operationId: string | undefined,
  schools: number,
): string | undefined {
  if (operationId) return undefined;
  return schools > 0
    ? 'Curriculum files belong to one school or program. Choose one in the workspace menu at the top.'
    : 'Curriculum files belong to a school or program, and this workspace has none that you can work in. Switch to a workspace that has one, or add one under Operations on the organization page first.';
}
