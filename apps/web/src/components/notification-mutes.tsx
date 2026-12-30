import {
  Button,
  Notice,
  Panel,
  QueryState,
  RecordList,
  RecordRow,
  Stack,
} from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { formatDate } from '../lib/format.js';
import { useNotificationActions } from '../lib/notifications.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

const kindLabel = { conversation: 'Conversation', class: 'Class' } as const;

/** What the person muted from a notification, and the way to undo it. */
export function NotificationMutes() {
  const { client, scopeKey } = useScopedSdk();
  const actions = useNotificationActions();
  const mutes = useSdkQuery(`${scopeKey}:notification-mutes`, async (signal) =>
    unwrap(await client.GET('/api/v1/me/notification-mutes', { signal })),
  );
  return (
    <Panel
      title="Muted conversations and classes"
      description="Updates from these arrive already read and are not emailed or sent to your devices. Missing work and urgent notices always reach you. To mute one, open the menu on one of its notifications."
    >
      <Stack>
        {actions.error ? <Notice tone="danger">{actions.error}</Notice> : null}
        <QueryState
          loading={
            mutes.loading && !mutes.data ? 'Loading what you muted.' : undefined
          }
          error={
            mutes.error && !mutes.data
              ? 'What you muted could not be loaded.'
              : undefined
          }
          onRetry={() => void mutes.refetch()}
        >
          <RecordList
            label="Muted conversations and classes"
            empty="Nothing is muted."
          >
            {(mutes.data?.items ?? []).map((item) => {
              const title = item.title ?? 'No longer available';
              return (
                <RecordRow
                  key={`${item.kind}:${item.subjectId}`}
                  title={title}
                  context={kindLabel[item.kind]}
                  detail={`Muted ${formatDate(item.mutedAt)}`}
                  actions={
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`Unmute ${title}`}
                      disabled={Boolean(actions.pending)}
                      onClick={() =>
                        void actions.setMute(
                          { kind: item.kind, subjectId: item.subjectId },
                          false,
                          mutes.refetch,
                        )
                      }
                    >
                      Unmute
                    </Button>
                  }
                />
              );
            })}
          </RecordList>
        </QueryState>
      </Stack>
    </Panel>
  );
}
