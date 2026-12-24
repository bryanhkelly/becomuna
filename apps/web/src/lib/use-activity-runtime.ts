import { useLayoutEffect, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import {
  createActivityRuntime,
  type ActivityRuntimeScope,
} from './activity-runtime.js';

/** Candidate shell binding; mount only after the generated SDK, consent,
 * database migration and ingestion route have been accepted. The host must
 * pass undefined while restoring, signing out or changing context. */
export function useActivityRuntime(scope: ActivityRuntimeScope | undefined) {
  const { pathname, key } = useLocation();
  const runtime = useMemo(
    () =>
      createActivityRuntime({
        newId: () => crypto.randomUUID(),
        doc: document,
      }),
    [],
  );

  useLayoutEffect(() => {
    runtime.sync(scope, pathname, key);
  }, [runtime, scope, pathname, key]);

  useLayoutEffect(() => {
    const flush = () => void runtime.flush();
    const flushWhenHidden = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    const timer = window.setInterval(flush, 15_000);
    document.addEventListener('visibilitychange', flushWhenHidden);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', flushWhenHidden);
      runtime.dispose();
    };
  }, [runtime]);
}
