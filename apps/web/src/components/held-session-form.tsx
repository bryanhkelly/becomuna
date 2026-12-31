import {
  Button,
  Field,
  Input,
  Notice,
  Panel,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import {
  dateTimeInput,
  momentOfInput,
  timeZoneLabel,
} from '../lib/calendar-time.js';
import type { SessionRooms } from '../lib/session-rooms.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';

/** True when the session has ended without having been opened here. */
export function wasNeverOpened(session: SessionRooms): boolean {
  return (
    session.teaches &&
    session.state === 'scheduled' &&
    session.runId === null &&
    session.deliveryMode !== 'facilitated' &&
    Date.parse(session.endsAt) <= Date.parse(session.readAt)
  );
}

/** Records a session that took place while Becomuna could not be reached. */
export function HeldSessionForm({
  session,
  onRecorded,
}: {
  session: SessionRooms;
  onRecorded: () => Promise<void>;
}) {
  const { client, headers } = useScopedSdk();
  const mutation = useSdkMutation<string>();
  const [startedAt, setStartedAt] = useState(() =>
    dateTimeInput(session.startsAt, session.timezone),
  );
  const [endedAt, setEndedAt] = useState(() =>
    dateTimeInput(session.endsAt, session.timezone),
  );
  const [reason, setReason] = useState('');
  const from = momentOfInput(startedAt, session.timezone);
  const to = momentOfInput(endedAt, session.timezone);
  const problem =
    !from || !to
      ? 'Enter both times.'
      : from >= to
        ? 'The end must be after the start.'
        : undefined;
  const zone = `In ${timeZoneLabel(session.timezone)}.`;
  return (
    <Panel
      title="Did this session take place?"
      description="It was never opened here. If you taught it, for example while the internet was down, record it now and then take attendance."
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (problem || !from || !to || !reason.trim() || mutation.pending)
            return;
          const body = {
            startedAt: from.toISOString(),
            endedAt: to.toISOString(),
            reason: reason.trim(),
          };
          void mutation.execute(
            async (runId) =>
              unwrap(
                await client.POST(
                  '/api/v1/class-sessions/{occurrenceId}/held-record',
                  {
                    headers,
                    params: { path: { occurrenceId: session.occurrenceId } },
                    body: { runId, ...body },
                  },
                ),
              ).runId,
            { intent: JSON.stringify(body), refresh: [onRecorded] },
          );
        }}
      >
        <Stack gap="standard">
          <Field label="Began" required description={zone}>
            <Input
              type="datetime-local"
              value={startedAt}
              onChange={(event) => setStartedAt(event.target.value)}
            />
          </Field>
          <Field label="Ended" required description={zone}>
            <Input
              type="datetime-local"
              value={endedAt}
              onChange={(event) => setEndedAt(event.target.value)}
            />
          </Field>
          <Field
            label="Why it was not opened"
            required
            description="Kept in the record."
          >
            <Input
              value={reason}
              maxLength={500}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
          {problem ? <Notice tone="attention">{problem}</Notice> : null}
          <MutationNotice
            error={mutation.error}
            refreshError={mutation.refreshError}
          />
          <Button
            type="submit"
            loading={mutation.pending}
            disabled={Boolean(problem) || !reason.trim()}
          >
            Record that it took place
          </Button>
        </Stack>
      </form>
    </Panel>
  );
}
