/** Index offering versions in one pass, retaining their canonical list order. */
export function groupOfferingsByProgram<T extends { programId: string }>(
  offerings: readonly T[],
): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const offering of offerings) {
    const existing = grouped.get(offering.programId);
    if (existing) existing.push(offering);
    else grouped.set(offering.programId, [offering]);
  }
  return grouped;
}
