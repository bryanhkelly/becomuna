/** Summarize only the returned API page, never a reporting population. */
export function summarizeEvidencePage<T extends { state: string }>(
  records: readonly T[],
  focus: string | null,
) {
  const stateOf = (record: T) => record.state.trim() || 'Unknown';
  const counts = new Map<string, number>();
  for (const record of records) {
    const state = stateOf(record);
    counts.set(state, (counts.get(state) ?? 0) + 1);
  }
  const points = Array.from(counts, ([id, value]) => ({
    id,
    label: id,
    value,
  })).sort((a, b) => a.id.localeCompare(b.id));
  const selectedState = focus && counts.has(focus) ? focus : null;
  return {
    points,
    selectedState,
    rows: records.filter(
      (record) => !selectedState || stateOf(record) === selectedState,
    ),
  };
}
