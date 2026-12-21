import { useState } from 'react';

/** Card or list presentation of a Brentwood DiscoveryCollection. */
export type CollectionViewMode = 'cards' | 'list';

/**
 * The person's card or list choice for one collection. Cards are the
 * default; the choice lasts while the page is open.
 */
export function useCollectionViewMode() {
  return useState<CollectionViewMode>('cards');
}
