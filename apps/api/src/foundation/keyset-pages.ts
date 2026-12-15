/** Traverse an existing authorized projection without silently truncating it.
 * A full page must advance its cursor; malformed projections fail closed.
 */
export async function* keysetPages<T>(
  load: (after: string | null) => Promise<{ rows: T[] }>,
  cursorOf: (row: T) => string,
  pageSize = 100,
): AsyncGenerator<T[]> {
  let after: string | null = null;
  const seen = new Set<string>();
  for (;;) {
    const { rows } = await load(after);
    if (rows.length > pageSize) throw new Error('Invalid keyset page size.');
    if (rows.length === 0) return;
    if (rows.length < pageSize) {
      yield rows;
      return;
    }
    const next = cursorOf(rows[rows.length - 1]!);
    if (!next || seen.has(next)) {
      throw new Error('Keyset cursor did not advance.');
    }
    seen.add(next);
    yield rows;
    after = next;
  }
}
