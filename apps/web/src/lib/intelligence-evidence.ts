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

export type EvidenceBatch<T> = {
  items: T[];
  nextCursor: string | null;
};

/** Bounded live inventory, not a transactional reporting snapshot. */
export async function collectEvidence<T extends { id: string }>(
  load: (
    signal: AbortSignal,
    cursor: string | undefined,
  ) => Promise<EvidenceBatch<T>>,
  signal: AbortSignal,
  maxPages = 10,
) {
  const items: T[] = [];
  const ids = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  for (let page = 1; page <= maxPages; page += 1) {
    signal.throwIfAborted();
    const result = await load(signal, cursor);
    signal.throwIfAborted();
    for (const record of result.items) {
      if (ids.has(record.id)) {
        throw new Error('Records changed during the read. Refresh the source.');
      }
      ids.add(record.id);
      items.push(record);
    }
    if (!result.nextCursor) {
      return { items, pages: page, complete: true };
    }
    if (cursors.has(result.nextCursor)) {
      throw new Error('Source pagination repeated a cursor. Refresh the source.');
    }
    cursors.add(result.nextCursor);
    cursor = result.nextCursor;
  }
  return { items, pages: maxPages, complete: false };
}

/** Exact decimal arithmetic for invoice records, separated by currency. */
export function invoiceBalances(
  records: readonly {
    currency: string;
    total: string;
    allocated: string;
    outstanding: string;
  }[],
) {
  function units(value: string): bigint {
    if (!/^-?[0-9]{1,18}(\.[0-9]{1,6})?$/.test(value)) {
      throw new Error('Invalid invoice amount returned by the source.');
    }
    const negative = value.startsWith('-');
    const [whole = '0', fraction = ''] = value.replace(/^-/, '').split('.');
    const amount = BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, '0'));
    return negative ? -amount : amount;
  }
  function decimal(value: bigint): string {
    const magnitude = value < 0n ? -value : value;
    const fraction = (magnitude % 1000000n).toString().padStart(6, '0');
    return (
      (value < 0n ? '-' : '') +
      (magnitude / 1000000n).toString() +
      '.' +
      fraction
    );
  }
  const groups = new Map<
    string,
    { count: number; total: bigint; allocated: bigint; outstanding: bigint }
  >();
  for (const row of records) {
    if (!/^[A-Z]{3}$/.test(row.currency)) {
      throw new Error('Invalid invoice currency returned by the source.');
    }
    const group = groups.get(row.currency) ?? {
      count: 0,
      total: 0n,
      allocated: 0n,
      outstanding: 0n,
    };
    group.count += 1;
    group.total += units(row.total);
    group.allocated += units(row.allocated);
    group.outstanding += units(row.outstanding);
    groups.set(row.currency, group);
  }
  return Array.from(groups, ([currency, group]) => ({
    currency,
    count: group.count,
    total: decimal(group.total),
    allocated: decimal(group.allocated),
    outstanding: decimal(group.outstanding),
  })).sort((a, b) => a.currency.localeCompare(b.currency));
}
