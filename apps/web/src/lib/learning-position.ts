import { useCallback, useEffect, useRef } from 'react';
import { isPersonalContext } from './personal-context.js';
import { useScopedSdk } from './use-scoped-sdk.js';

/**
 * Remembers what the signed-in learner opened in a class, so My Learning can
 * take them back to it on any device. It is a convenience: when it cannot be
 * saved, My Learning goes on from what they finished, and nothing is said here.
 */
export function useRememberPosition(
  classId: string,
  kind: 'activity' | 'assignment',
) {
  const { client, headers, session } = useScopedSdk();
  const personal = isPersonalContext(session);
  const saved = useRef('');
  return useCallback(
    (id: string) => {
      if (!personal || saved.current === id) return;
      saved.current = id;
      client
        .PUT('/api/v1/classes/{classId}/learning-position', {
          headers,
          params: { path: { classId } },
          body: { kind, id },
        })
        .catch(() => {
          saved.current = '';
        });
    },
    [classId, client, headers, kind, personal],
  );
}

/** Remembers a position as soon as it is on the screen. */
export function useOpenedPosition(
  classId: string,
  kind: 'activity' | 'assignment',
  id: string | undefined,
) {
  const remember = useRememberPosition(classId, kind);
  useEffect(() => {
    if (id) remember(id);
  }, [id, remember]);
}
