import {
  Button,
  WorkspaceNotice,
  Typography,
} from '@becomuna/brentwood';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  meetingAvailability,
  type MeetingSchedule,
} from '../lib/meeting-availability.js';
import { createApi, unwrap } from '../lib/api.js';
import { useApiContext } from '../lib/api-context.js';
import { safeMeetingUrl } from '../lib/meeting-navigation.js';
import { useSession } from '../lib/session.js';

export function MeetingLaunchButton({
  occurrenceId,
  schedule,
  audience = 'staff',
}: {
  occurrenceId: string;
  schedule?: MeetingSchedule;
  audience?: 'learner' | 'staff';
}) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const [pending, setPending] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const availability = schedule
    ? meetingAvailability(schedule, now, audience)
    : null;
  const [error, setError] = useState<string>();
  const active = useRef<AbortController | undefined>(undefined);
  useEffect(() => {
    return () => active.current?.abort();
  }, [occurrenceId, scopeKey]);
  useEffect(() => {
    if (!schedule) return;
    const interval = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(interval);
  }, [schedule]);

  async function join() {
    if (availability && !availability.canJoin) return;
    if (active.current && !active.current.signal.aborted) return;
    const tab = window.open('about:blank', '_blank');
    if (!tab) {
      setError('Allow pop-ups to open the authorized meeting in a new tab.');
      return;
    }
    tab.opener = null;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setError(undefined);
    try {
      const result = unwrap(
        await client.POST(
          '/api/v1/class-sessions/{occurrenceId}/meeting-launch',
          {
            headers,
            signal: controller.signal,
            params: { path: { occurrenceId } },
          },
        ),
      );
      if (controller.signal.aborted || tab.closed) {
        tab.close();
        return;
      }
      if (result.occurrenceId !== occurrenceId) {
        throw new Error('The meeting could not be verified for this session.');
      }
      tab.location.replace(safeMeetingUrl(result.url, result.provider));
    } catch {
      tab.close();
      if (!controller.signal.aborted) {
        setError(
          'No authorized online meeting could be opened for this session. Verify the schedule or try again.',
        );
      }
    } finally {
      if (active.current === controller) {
        active.current = undefined;
        setPending(false);
      }
    }
  }

  if (
    availability?.status === 'not_online' ||
    availability?.status === 'staff_only'
  ) {
    return null;
  }
  return (
    <div className="page-stack">
      <div className="action-row">
        <Button
          type="button"
          variant="outline"
          loading={pending}
          disabled={pending || (availability !== null && !availability.canJoin)}
          onClick={() => void join()}
        >
          Join online meeting
        </Button>
      </div>
      {availability?.message ? (
        <Typography as="p" variant="caption" tone="muted" role="status">
          {availability.message}
        </Typography>
      ) : null}
      {error ? (
        <WorkspaceNotice tone="danger" announcement="assertive">
          {error}
        </WorkspaceNotice>
      ) : null}
    </div>
  );
}
