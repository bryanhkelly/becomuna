import { useEffect } from 'react';
import { nameAddress } from './address.js';

/** Shows a loaded record's name in its address. Not for people. */
export function useAddressName(
  id: string | null | undefined,
  name: string | null | undefined,
): void {
  useEffect(() => {
    if (id && name) nameAddress(id, name);
  }, [id, name]);
}
