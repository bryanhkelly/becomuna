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
