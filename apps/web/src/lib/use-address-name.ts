import { useEffect } from 'react';
import { nameAddress, nameAddresses } from './address.js';

/** Shows a loaded record's name in its address. Not for people. */
export function useAddressName(
  id: string | null | undefined,
  name: string | null | undefined,
): void {
  useEffect(() => {
    if (id && name) nameAddress(id, name);
  }, [id, name]);
}

/** Names the records of a list, so its links show names before they are
 * opened. Not for people or personal appointments. */
export function useAddressNames<
  K extends string = 'id',
  T extends Record<K, string> & { title?: string; name?: string } = Record<
    K,
    string
  > & { title?: string; name?: string },
>(rows: readonly T[] | undefined, idField: K = 'id' as K): void {
  useEffect(() => {
    if (rows)
      nameAddresses(
        rows.map((row) => [row[idField], row.title ?? row.name ?? ''] as const),
      );
  }, [rows, idField]);
}
