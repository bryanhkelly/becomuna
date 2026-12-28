export type LevelLimit = { level: string; seats: number };

export function formatLevelLimits(items: readonly LevelLimit[]): string {
  return items.map((item) => `${item.level}, ${item.seats}`).join('\n');
}

/** Reads one "Grade 4, 20" on each line; says what is wrong with the first bad one. */
export function parseLevelLimits(
  text: string,
): { items: LevelLimit[] } | { error: string } {
  const items: LevelLimit[] = [];
  const seen = new Set<string>();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const match = /^\s*(.{1,80}?)\s*[,\t]\s*(\d{1,6})\s*$/.exec(line);
    const level = match?.[1] ?? '';
    const seats = Number(match?.[2]);
    if (!level || seats > 100_000)
      return {
        error: `Write "${line.trim()}" as a grade, a comma and a number of seats.`,
      };
    if (seen.has(level.toLowerCase()))
      return { error: `${level} is listed twice.` };
    seen.add(level.toLowerCase());
    items.push({ level, seats });
  }
  return items.length > 60 ? { error: 'List up to 60 grades.' } : { items };
}
