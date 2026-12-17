import { useEffect, useSyncExternalStore } from 'react';

/**
 * Device-local registry of editors that hold unsubmitted draft values.
 *
 * Only presence is tracked: draft values themselves are never copied,
 * persisted or transmitted, so sensitive input stays in its owning form.
 */
const dirtyEditors = new Set<symbol>();
const listeners = new Set<() => void>();

function publish() {
  for (const listener of listeners) listener();
}

export function markUnsavedChanges(owner: symbol, dirty: boolean) {
  const had = dirtyEditors.has(owner);
  if (dirty === had) return;
  if (dirty) dirtyEditors.add(owner);
  else dirtyEditors.delete(owner);
  publish();
}

export function hasUnsavedChanges(): boolean {
  return dirtyEditors.size > 0;
}

/** Forget every registration once the user explicitly chose to discard. */
export function discardUnsavedChanges() {
  if (dirtyEditors.size === 0) return;
  dirtyEditors.clear();
  publish();
}

export function subscribeUnsavedChanges(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useHasUnsavedChanges(): boolean {
  return useSyncExternalStore(
    subscribeUnsavedChanges,
    hasUnsavedChanges,
    () => false,
  );
}

/** Register one editor's dirty state for the lifetime of the component. */
export function useUnsavedChangesRegistration(owner: symbol, dirty: boolean) {
  useEffect(() => {
    markUnsavedChanges(owner, dirty);
  }, [owner, dirty]);
  useEffect(() => () => markUnsavedChanges(owner, false), [owner]);
}

/** Plain in-application navigation that would replace the current page. */
export function interceptableNavigation(
  event: Pick<
    MouseEvent,
    | 'button'
    | 'metaKey'
    | 'ctrlKey'
    | 'shiftKey'
    | 'altKey'
    | 'defaultPrevented'
  >,
  anchor: Pick<HTMLAnchorElement, 'href' | 'target' | 'hasAttribute'>,
  current: Pick<Location, 'origin' | 'pathname' | 'search'>,
): string | null {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return null;
  if (
    (anchor.target && anchor.target !== '_self') ||
    anchor.hasAttribute('download')
  )
    return null;
  let url: URL;
  try {
    url = new URL(anchor.href);
  } catch {
    return null;
  }
  if (url.origin !== current.origin) return null;
  if (url.pathname === current.pathname && url.search === current.search)
    return null;
  return `${url.pathname}${url.search}${url.hash}`;
}
