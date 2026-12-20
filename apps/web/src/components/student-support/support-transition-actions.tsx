import { Button, Inline, Stack } from '@becomuna/brentwood';
import { useSdkMutation } from '../../lib/use-sdk-mutation.js';
import { MutationNotice } from '../mutation-notice.js';
import type { Transition } from '../../lib/student-support.js';

/**
 * The state changes a referral, plan or action may take next. One command
 * runs at a time; its retry key follows the state it was sent for, and an
 * accepted change reads the record again.
 */
export function SupportTransitionActions<S extends string>({
  transitions,
  run,
  refresh,
  blocked,
}: {
  transitions: readonly (Transition<S> & { blocked?: string })[];
  run: (next: S, idempotencyKey: string) => Promise<unknown>;
  refresh: readonly (() => Promise<void>)[];
  /** Why the offered changes cannot be made yet, if they cannot. */
  blocked?: string;
}) {
  const mutation = useSdkMutation<unknown>();
  if (!transitions.length) return null;
  const reason = blocked ?? transitions.find((item) => item.blocked)?.blocked;
  return (
    <Stack gap="compact">
      <Inline gap="compact" wrap>
        {transitions.map((transition) => (
          <Button
            key={transition.next}
            type="button"
            size="sm"
            variant={transition.destructive ? 'secondary' : 'default'}
            disabled={
              mutation.pending || Boolean(blocked ?? transition.blocked)
            }
            loading={mutation.pending}
            onClick={() =>
              void mutation.execute((key) => run(transition.next, key), {
                refresh,
                intent: transition.next,
              })
            }
          >
            {transition.label}
          </Button>
        ))}
      </Inline>
      {reason ? <p>{reason}</p> : null}
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
      />
    </Stack>
  );
}
