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

/** Search only the institution-scoped records returned by the server. */
export function matchingAcademicStudents<T extends { studentNumber: string }>(
  students: readonly T[],
  query: string,
): T[] {
  const needle = query.trim().toLowerCase();
  return students
    .filter((student) => student.studentNumber.toLowerCase().includes(needle))
    .sort((a, b) => a.studentNumber.localeCompare(b.studentNumber));
}

/** Never offer a known superseded or other-student issuance as a correction. */
export function transcriptCorrectionOptions<
  T extends {
    id: string;
    learnerId: string;
    studentRecordId: string;
    supersedesId: string | null;
    issuedAt: string | null;
  },
>(
  records: readonly T[],
  studentRecordId: string,
  learnerId: string,
): (T & { issuedAt: string })[] {
  const issued = records.filter(
    (row): row is T & { issuedAt: string } =>
      row.studentRecordId === studentRecordId &&
      row.learnerId === learnerId &&
      Boolean(row.issuedAt),
  );
  const superseded = returnedSupersededTranscripts(issued);
  return issued
    .filter((row) => !superseded.has(row.id))
    .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
}
