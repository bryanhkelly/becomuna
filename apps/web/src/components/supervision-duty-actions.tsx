import { Button } from '@becomuna/brentwood';
import { useRef, useState } from 'react';
import { requestId, unwrap } from '../lib/api.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';

type DutyAction = 'check_in' | 'check_out';

/**
 * The supervising person's own duty check-in and check-out for one
 * supervision placement. Each intent keeps one event and request identity
 * until accepted, so a retry after a lost response replays the same command.
 */
export function SupervisionDutyActions({
  supervisionStaffId,
  released,
  onRecorded,
}: {
  supervisionStaffId: string;
  released: boolean;
  onRecorded?: () => void;
}) {
  const { client, headers } = useScopedSdk();
  const [pending, setPending] = useState<DutyAction>();
  const mutation = useSdkMutation<string>();
  const attempts = useRef(
    new Map<string, { eventId: string; requestId: string }>(),
  );
  const busy = useRef(false);

  async function recordDuty(action: DutyAction) {
    if (busy.current) return;
    busy.current = true;
    setPending(action);
    const command = attempts.current.get(action) ?? {
      eventId: requestId(),
      requestId: requestId(),
    };
    attempts.current.set(action, command);
    try {
      await mutation.execute(
        async () => {
          unwrap(
            await client.POST(
              '/api/v1/supervision-assignments/{supervisionStaffId}/duty',
              {
                headers,
                params: { path: { supervisionStaffId } },
                body: { ...command, action },
              },
            ),
          );
          return action === 'check_in'
            ? 'You are checked in for room duty.'
            : 'You are checked out of room duty.';
        },
        {
          onAccepted: () => {
            attempts.current.delete(action);
            onRecorded?.();
          },
        },
      );
    } finally {
      busy.current = false;
      setPending(undefined);
    }
  }

  return (
    <>
      <div className="action-row">
        <Button
          type="button"
          size="sm"
          onClick={() => void recordDuty('check_in')}
          loading={pending === 'check_in'}
          disabled={released || Boolean(pending)}
        >
          Check in for duty
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void recordDuty('check_out')}
          loading={pending === 'check_out'}
          disabled={released || Boolean(pending)}
        >
          Check out of duty
        </Button>
      </div>
      {mutation.result ? <small>{mutation.result}</small> : null}
      <MutationNotice
        error={mutation.error}
        refreshError={mutation.refreshError}
      />
    </>
  );
}
