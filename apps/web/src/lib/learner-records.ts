/** Never combine records for different represented subjects in one learner view. */
export function representedRecords<T extends { learnerId: string }>(
  items: readonly T[],
  learnerId: string,
): T[] {
  return items.filter((item) => item.learnerId === learnerId);
}

export function currentAttendance<
  T extends { learnerId: string; isCurrent: boolean; attendanceDate: string },
>(items: readonly T[], learnerId: string): T[] {
  return representedRecords(items, learnerId)
    .filter((item) => item.isCurrent)
    .sort((a, b) => b.attendanceDate.localeCompare(a.attendanceDate));
}

/** A grade is a flexible policy result, not a browser-computed score. */
export function transcriptGradeLabel(result: unknown): string {
  const grade =
    result !== null && typeof result === 'object' && 'grade' in result
      ? result.grade
      : result;
  if (typeof grade === 'string' && grade.trim()) return grade;
  if (typeof grade === 'number' && Number.isFinite(grade)) return String(grade);
  return 'Grade format unavailable';
}

/** Only assert supersession when an authorized successor was actually returned. */
export function returnedSupersededTranscripts(
  records: readonly {
    id: string;
    learnerId: string;
    studentRecordId: string;
    supersedesId: string | null;
    issuedAt: string | null;
  }[],
): Set<string> {
  const byId = new Map(records.map((record) => [record.id, record]));
  const superseded = new Set<string>();
  for (const record of records) {
    if (!record.issuedAt || !record.supersedesId) continue;
    const prior = byId.get(record.supersedesId);
    if (
      prior?.issuedAt &&
      prior.learnerId === record.learnerId &&
      prior.studentRecordId === record.studentRecordId
    ) {
      superseded.add(prior.id);
    }
  }
  return superseded;
}
