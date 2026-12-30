/**
 * The programs whose official records an organization can manage: its schools,
 * and any other program that already has them on or in use.
 */
export function officialRecordPrograms<
  Program extends { operationId: string; enabled: boolean; inUse: boolean },
>(
  programs: readonly Program[],
  operations: readonly { id: string; kind: string }[],
): Program[] {
  const schools = new Set(
    operations.filter((item) => item.kind === 'school').map((item) => item.id),
  );
  return programs.filter(
    (item) => item.enabled || item.inUse || schools.has(item.operationId),
  );
}
