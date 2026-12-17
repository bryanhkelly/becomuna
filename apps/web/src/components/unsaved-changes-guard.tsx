import { UnsavedChangesDialog } from '@becomuna/brentwood';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  discardUnsavedChanges,
  hasUnsavedChanges,
  interceptableNavigation,
  useHasUnsavedChanges,
} from '../lib/unsaved-changes.js';

/**
 * Asks before an in-application link replaces a page with unsaved form input.
 * Reloads and closing the tab are covered by each form's Brentwood
 * `UnsavedChangesNotice`. Draft values are discarded, never stored.
 */
export function UnsavedChangesGuard() {
  const dirty = useHasUnsavedChanges();
  const navigate = useNavigate();
  const location = useLocation();
  const [pending, setPending] = useState<string | null>(null);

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
      setPending(destination);
    }
    document.addEventListener('click', intercept, true);
    return () => document.removeEventListener('click', intercept, true);
  }, [dirty]);

  // A completed navigation (including Back) closes any stale prompt.
  useEffect(() => {
    setPending(null);
  }, [location.pathname, location.search]);

  return (
    <UnsavedChangesDialog
      open={pending !== null}
      onStay={() => setPending(null)}
      onDiscard={() => {
        const destination = pending;
        setPending(null);
        discardUnsavedChanges();
        if (destination) void navigate(destination);
      }}
    />
  );
}
