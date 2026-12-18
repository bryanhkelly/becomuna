import {
  ActionDialog,
  Button,
  Field,
  Inline,
  Input,
  Notice,
  Panel,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { webConfiguration } from '../lib/config.js';
import { formatDateTime } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

/** Absolute subscription address for a feed path from the API origin. */
export function calendarFeedAddress(path: string, apiBaseUrl: string): string {
  return new URL(path, `${apiBaseUrl.replace(/\/$/, '')}/`).toString();
}

/** Private subscription address for external calendar apps. The address is
 * shown once, when it is created; a new one replaces any earlier address. */
export function CalendarFeedPanel() {
  const { client, scopeKey } = useScopedSdk();
  const [confirmOff, setConfirmOff] = useState(false);
  const feed = useSdkQuery(`${scopeKey}:calendar-feed`, async (signal) =>
    unwrap(await client.GET('/api/v1/me/calendar/feed', { signal })),
  );
  const create = useSdkMutation<{ createdAt: string; path: string }>();
  const revoke = useSdkMutation<unknown>();
  const address = create.result
    ? calendarFeedAddress(create.result.path, webConfiguration.apiBaseUrl)
    : null;
  const active = feed.data?.active === true;

  return (
    <Panel
      title="Subscribe in another calendar"
      description="Add your Becomuna calendar to Google Calendar, Apple Calendar or Outlook with a private address. Those apps refresh it on their own schedule, often every few hours. Anyone with the address can see your event titles and times."
    >
      {feed.error instanceof Error ? (
        <Notice tone="attention">{feed.error.message}</Notice>
      ) : null}
      {create.error instanceof Error ? (
        <Notice tone="danger">{create.error.message}</Notice>
      ) : null}
      {address ? (
        <>
          <Field
            label="Subscription address"
            description="Copy it now: it is shown only once. Add it in your calendar app as a calendar from a URL."
          >
            <Input
              readOnly
              value={address}
              onFocus={(event) => event.currentTarget.select()}
            />
          </Field>
          <Inline>
            <Button
              type="button"
              variant="secondary"
              onClick={() => void navigator.clipboard?.writeText(address)}
            >
              Copy address
            </Button>
          </Inline>
        </>
      ) : active && feed.data?.createdAt ? (
        <Notice tone="info">
          Subscription address created {formatDateTime(feed.data.createdAt)}. To
          see it again, create a new address; the old one stops working.
        </Notice>
      ) : null}
      <Inline>
        <Button
          type="button"
          variant={active ? 'outline' : 'default'}
          disabled={feed.loading || create.pending || revoke.pending}
          onClick={() =>
            void create.execute(
              async () =>
                unwrap(await client.POST('/api/v1/me/calendar/feed', {})),
              { intent: 'calendar-feed:create', refresh: [feed.refetch] },
            )
          }
        >
          {active ? 'Create a new address' : 'Create subscription address'}
        </Button>
        {active ? (
          <Button
            type="button"
            variant="outline"
            disabled={create.pending || revoke.pending}
            onClick={() => setConfirmOff(true)}
          >
            Turn off
          </Button>
        ) : null}
      </Inline>
      <ActionDialog
        open={confirmOff}
        title="Turn off the subscription address?"
        description="Calendar apps using it stop receiving updates. You can create a new address later."
        confirmLabel="Turn off"
        destructive
        pending={revoke.pending}
        onConfirm={() => {
          void revoke.execute(
            async () =>
              unwrap(await client.DELETE('/api/v1/me/calendar/feed', {})),
            {
              intent: 'calendar-feed:revoke',
              refresh: [feed.refetch],
              onAccepted: () => {
                create.reset();
                setConfirmOff(false);
              },
            },
          );
        }}
        onClose={() => setConfirmOff(false)}
      >
        {revoke.error instanceof Error ? (
          <Notice tone="danger">{revoke.error.message}</Notice>
        ) : null}
      </ActionDialog>
    </Panel>
  );
}
