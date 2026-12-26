import { useState } from 'react';
import type { CollectionView } from '@becomuna/brentwood/pages';

const storagePrefix = 'becomuna.collection-view.';

function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/** The view last chosen for a collection in this browser; cards until then. */
export function storedCollectionView(
  collection: string,
  store: Storage | undefined = storage(),
): CollectionView {
  try {
    return store?.getItem(storagePrefix + collection) === 'list'
      ? 'list'
      : 'cards';
  } catch {
    return 'cards';
  }
}

export function storeCollectionView(
  collection: string,
  view: CollectionView,
  store: Storage | undefined = storage(),
) {
  try {
    store?.setItem(storagePrefix + collection, view);
  } catch {
    // Blocked storage: the choice still applies while the page is open.
  }
}

/**
 * The person's card or list choice for one collection, remembered in this
 * browser. It is a display preference only, never account data.
 */
export function useCollectionViewMode(collection: string) {
  const [view, setView] = useState<CollectionView>(() =>
    storedCollectionView(collection),
  );
  function choose(next: CollectionView) {
    setView(next);
    storeCollectionView(collection, next);
  }
  return [view, choose] as const;
}
