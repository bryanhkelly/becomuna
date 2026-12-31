import { useEffect, useSyncExternalStore } from 'react';
import { toAppPath } from './address.js';

/**
 * Device-local registry of editors that hold unsubmitted draft values.
 *
 * Only presence is tracked here: draft values are never copied or transmitted,
 * so sensitive input stays in its owning form. The few long forms that recover
 * after a closed tab keep theirs through `device-draft-storage.ts`.
 */
const dirtyEditors = new Set<symbol>();
/** Editors the user chose to discard for the navigation in progress. */
const discarded = new Set<symbol>();
const listeners = new Set<() => void>();
let leaveConfirmation: ((leave: () => void) => void) | null = null;

function publish() {
  for (const listener of listeners) listener();
}

export function markUnsavedChanges(owner: symbol, dirty: boolean) {
  const had = dirtyEditors.has(owner);
  if (dirty === had) return;
  if (dirty) dirtyEditors.add(owner);
  else {
    dirtyEditors.delete(owner);
    discarded.delete(owner);
  }
  publish();
}

export function hasUnsavedChanges(): boolean {
  for (const owner of dirtyEditors) if (!discarded.has(owner)) return true;
  return false;
}

/** Stop protecting the current drafts for the navigation the user chose to
 * make. Editors that are still mounted afterwards are protected again by
 * `restoreUnsavedChanges`. */
export function discardUnsavedChanges() {
  if (!hasUnsavedChanges()) return;
  for (const owner of dirtyEditors) discarded.add(owner);
  publish();
}

/** Whether the person chose to leave this editor without saving it. */
export function isDiscardingUnsavedChanges(owner: symbol): boolean {
  return discarded.has(owner);
}

/** Protect every still-registered draft again after a navigation settles. */
export function restoreUnsavedChanges() {
  if (discarded.size === 0) return;
  discarded.clear();
  publish();
}

/** Installed by the application's unsaved-changes guard. */
export function setLeaveConfirmation(
  confirm: ((leave: () => void) => void) | null,
) {
  leaveConfirmation = confirm;
}

/** Run an action that leaves the current page, such as a programmatic
 * navigation or sign-out, asking first while a form holds unsaved input. */
export function confirmLeave(leave: () => void) {
  if (hasUnsavedChanges() && leaveConfirmation) leaveConfirmation(leave);
  else leave();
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
  // An anchor may hold the canonical or the readable form of this address.
  if (
    toAppPath(url.pathname + url.search) ===
    toAppPath(current.pathname + current.search)
  )
    return null;
  return `${url.pathname}${url.search}${url.hash}`;
}
