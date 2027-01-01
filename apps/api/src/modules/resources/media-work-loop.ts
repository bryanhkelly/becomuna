export interface MediaWorkLoopOptions {
  /** Between passes while there is, or lately was, work. */
  intervalMs?: number;
  /** Between passes when nothing happens, so the database can sleep. */
  idleMs?: number;
  /** Least time between the end of one pass and one asked for. */
  gapMs?: number;
  /** The first failure of a run of failures. */
  onError?: (error: unknown) => void;
}

export interface MediaWorkLoop {
  /** Run a pass soon, for example right after a command closed a room. */
  nudge(): void;
  stop(): Promise<void>;
}

const fullBatch = 25;
// Longer than the longest wait before work is tried again (10 minutes).
const activeMs = 15 * 60_000;

/** Runs passes over leased work while the API runs. Several API instances are
 * safe: the database leases each item to one claimant. */
export function startMediaWorkLoop(
  pass: () => Promise<{ claimed: number }>,
  options: MediaWorkLoopOptions & { intervalMs: number },
): MediaWorkLoop {
  const { intervalMs, idleMs = 15 * 60_000, gapMs = 1_000 } = options;
  let stopped = false;
  let running: Promise<void> | undefined;
  let timer: NodeJS.Timeout | undefined;
  let activeUntil = 0;
  let lastEnd = 0;
  let asked = false;
  let failing = false;

  const schedule = (delay: number) => {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(tick, delay);
    timer.unref();
  };
  const soon = () => schedule(Math.max(0, lastEnd + gapMs - Date.now()));
  function tick() {
    if (stopped || running) return;
    asked = false;
    let full = false;
    running = pass()
      .then(({ claimed }) => {
        failing = false;
        full = claimed >= fullBatch;
        if (claimed) activeUntil = Date.now() + activeMs;
      })
      .catch((error: unknown) => {
        if (!failing) options.onError?.(error);
        failing = true;
      })
      .finally(() => {
        running = undefined;
        lastEnd = Date.now();
        // A full batch means more work is waiting.
        if (full) schedule(0);
        else if (asked) soon();
        else
          schedule(
            lastEnd < activeUntil ? intervalMs : Math.max(intervalMs, idleMs),
          );
      });
  }
  schedule(0);
  return {
    nudge() {
      if (running) asked = true;
      else soon();
    },
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running;
    },
  };
}
