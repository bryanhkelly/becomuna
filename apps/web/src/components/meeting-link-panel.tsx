import { Button, Panel } from '@becomuna/brentwood';
import { formText, OperationForm } from './operation-form.js';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

/**
 * The video meeting link of an appointment or organization event. People
 * taking part see "Join meeting"; the organizer can set or remove it. The
 * link never goes into calendar feeds or downloads.
 */
export function MeetingLinkPanel({
  eventId,
  open,
}: {
  eventId: string;
  open: boolean;
}) {
  const { client, scopeKey } = useScopedSdk();
  const link = useSdkQuery(
    `${scopeKey}:calendar-meeting-link:${eventId}`,
    async (signal) => {
      const result = await client.GET(
        '/api/v1/me/calendar/events/{eventId}/meeting-link',
        { signal, params: { path: { eventId } } },
      );
      if (result.response.status === 404) return null;
      return unwrap(result);
    },
  );
  const data = link.data;
  if (!data || (!data.url && !(data.canEdit && open))) return null;

  return (
    <Panel
      title="Meeting link"
      {...(data.canEdit
        ? {
            description:
              'People taking part see a Join meeting button. Use an https address from your video service.',
          }
        : {})}
    >
      {data.url && open ? (
        <div className="action-row">
          <Button asChild variant="secondary">
            <a href={data.url} target="_blank" rel="noopener noreferrer">
              Join meeting
            </a>
          </Button>
        </div>
      ) : null}
      {data.canEdit && open ? (
        <OperationForm
          compact
          draftKey={`${eventId}:${data.url ?? ''}`}
          fields={[
            {
              name: 'url',
              label: 'Meeting address',
              description: 'Leave empty and save to remove the link.',
              initialValue: data.url ?? '',
              validate: (value) => {
                const url = formText(value);
                return !url || /^https:\/\/\S+$/.test(url)
                  ? undefined
                  : 'Enter an address that starts with https://';
              },
            },
          ]}
          submitLabel="Save meeting link"
          successLabel="Meeting link saved."
          refresh={[link.refetch]}
          onSubmit={async (values) => {
            const url = formText(values.url);
            return unwrap(
              await client.PUT(
                '/api/v1/me/calendar/events/{eventId}/meeting-link',
                {
                  params: { path: { eventId } },
                  body: { url: url || null },
                },
              ),
            );
          }}
        />
      ) : null}
    </Panel>
  );
}
