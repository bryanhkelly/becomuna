import { Button, Panel, Stack } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { useSessionsITutor } from '../lib/tutoring.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';

/** On a tutoring session's calendar page, lets its tutor say it was held. */
export function EventTutoring({ eventId }: { eventId: string }) {
  const { client, headers } = useScopedSdk();
  const sessions = useSessionsITutor(true);
  const mark = useSdkMutation<unknown>(eventId);
  const item = sessions.data?.items.find((entry) => entry.eventId === eventId);
  if (!item) return null;
  const over = Date.parse(item.endsAt) < Date.now();
  return (
    <Panel title="Tutoring session">
      <Stack>
        <p>
          You tutor {item.learnerName}: {item.title}.
        </p>
        <MutationNotice
          error={mark.error}
          refreshError={mark.refreshError}
          accepted={
            mark.accepted && item.state === 'planned'
              ? 'Session marked as held.'
              : undefined
          }
        />
        {item.state === 'planned' ? (
          over ? (
            <span>
              <Button
                type="button"
                loading={mark.pending}
                disabled={mark.pending || mark.accepted}
                onClick={() =>
                  void mark.execute(
                    async () =>
                      unwrap(
                        await client.POST(
                          '/api/v1/tutoring-sessions/{sessionId}/held',
                          {
                            headers,
                            params: { path: { sessionId: item.sessionId } },
                          },
                        ),
                      ),
                    { intent: item.sessionId, refresh: [sessions.refetch] },
                  )
                }
              >
                Mark as held
              </Button>
            </span>
          ) : (
            <p>Come back here afterwards to mark it as held.</p>
          )
        ) : (
          <p>
            {item.state === 'held'
              ? 'You marked it as held. Your school confirms it next.'
              : 'Your school confirmed it was held.'}
          </p>
        )}
      </Stack>
    </Panel>
  );
}
