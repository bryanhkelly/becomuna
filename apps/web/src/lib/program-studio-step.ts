import { useLayoutEffect, useRef } from 'react';

/**
 * Identity of one Program Studio step's draft. Every step shares the settings
 * revision, so saving one step raises it for all of them. Unsaved answers
 * survive that: the draft restarts only for another program version or when
 * this step's own saved answers change, so another author's answers are shown
 * rather than overwritten under a newer expected revision.
 */
export function studioDraftKey(
  programVersionId: string | undefined,
  saved: unknown,
): string {
  return `${programVersionId ?? ''}:${JSON.stringify(saved)}`;
}

/**
 * What follows an accepted step: read the saved settings back, then open the
 * next step, so it starts from the revision it will be checked against. The
 * saved step stays pending until then. It does not move someone who opened
 * another step meanwhile, or when the settings could not be read back.
 */
export function useStudioAdvance(
  requested: string | null,
  open: (step: string) => void,
) {
  const latest = useRef(requested);
  useLayoutEffect(() => {
    latest.current = requested;
  }, [requested]);
  return (next: string, reads: readonly (() => Promise<void>)[]) =>
    async (): Promise<void> => {
      await Promise.all(reads.map((read) => read()));
      if (latest.current === requested) open(next);
    };
}
