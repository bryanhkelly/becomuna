import { UnsavedChangesDialog } from '@becomuna/brentwood';
import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  confirmLeave,
  discardUnsavedChanges,
  hasUnsavedChanges,
  interceptableNavigation,
  restoreUnsavedChanges,
  setLeaveConfirmation,
  useHasUnsavedChanges,
} from '../lib/unsaved-changes.js';

/** Programmatic navigation that asks first while a form holds unsaved input. */
export function useGuardedNavigate(): (to: string, state?: unknown) => void {
  const navigate = useNavigate();
  return useCallback(
    (to: string, state?: unknown) =>
      confirmLeave(() => void navigate(to, { state })),
    [navigate],
  );
}

/**
 * Asks before an in-application link, a guarded programmatic navigation
 * (`useGuardedNavigate`) or another `confirmLeave` action such as sign-out
 * replaces a page with unsaved form input.
 * Reloads and closing the tab are covered by each form's Brentwood
 * `UnsavedChangesNotice`. Draft values are discarded, never stored.
 */
export function UnsavedChangesGuard() {
  const dirty = useHasUnsavedChanges();
  const navigate = useNavigate();
  const location = useLocation();
  const [pending, setPending] = useState<(() => void) | null>(null);

  useEffect(() => {
    setLeaveConfirmation((leave) => setPending(() => leave));
    return () => setLeaveConfirmation(null);
  }, []);

  useEffect(() => {
    if (!dirty) return;
    function intercept(event: MouseEvent) {
      if (!hasUnsavedChanges()) return;
      const anchor =
        event.target instanceof Element
          ? event.target.closest<HTMLAnchorElement>('a[href]')
          : null;
      if (!anchor) return;
      const destination = interceptableNavigation(
        event,
        anchor,
        window.location,
      );
      if (!destination) return;
      event.preventDefault();
      event.stopPropagation();
      setPending(() => () => void navigate(destination));
    }
    document.addEventListener('click', intercept, true);
    return () => document.removeEventListener('click', intercept, true);
  }, [dirty, navigate]);

  // A completed navigation (including Back) closes any stale prompt.
  useEffect(() => {
    setPending(null);
    restoreUnsavedChanges();
  }, [location.pathname, location.search]);

  return (
    <UnsavedChangesDialog
      open={pending !== null}
      onStay={() => setPending(null)}
      onDiscard={() => {
        const leave = pending;
        setPending(null);
        discardUnsavedChanges();
        leave?.();
        // A form that is still on screen afterwards is protected again.
        window.setTimeout(restoreUnsavedChanges, 0);
      }}
    />
  );
}
