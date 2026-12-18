import {
  Button,
  Field,
  Inline,
  Input,
  Notice,
  Panel,
  Stack,
  Switch,
  TimeZoneField,
} from '@becomuna/brentwood';
import { useEffect, useMemo, useState } from 'react';
import { unwrap } from '../lib/api.js';
import { viewerTimeZone } from '../lib/format.js';
import {
  quietHoursChanged,
  quietHoursDraft,
  quietHoursProblem,
  quietHoursSummary,
  quietHoursTimeZoneOptions,
  type QuietHoursDraft,
} from '../lib/notification-quiet-hours.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';

/**
 * Quiet hours hold notification email during a daily window in the
 * person's time zone. Security and emergency email is never held, and in-app
 * notifications are not affected.
 */
export function NotificationQuietHours() {
  const { client, scopeKey } = useScopedSdk();
  const saved = useSdkQuery(
    `${scopeKey}:notification-quiet-hours`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/me/notification-quiet-hours', { signal }),
      ),
  );
  const stored = saved.data?.quietHours ?? null;
  const viewerZone = viewerTimeZone();
  const [draft, setDraft] = useState<QuietHoursDraft>(() =>
    quietHoursDraft(null, viewerZone),
  );
  useEffect(() => {
    if (saved.data)
      setDraft(quietHoursDraft(saved.data.quietHours, viewerZone));
  }, [saved.data, viewerZone]);
  const options = useMemo(
    () => quietHoursTimeZoneOptions(draft.timeZone, viewerZone),
    [draft.timeZone, viewerZone],
  );
  const mutation = useSdkMutation<unknown>();
  const problem = quietHoursProblem(draft);
  const busy = saved.loading || mutation.pending || !saved.data;

  function save() {
    if (problem) return;
    void mutation.execute(
      async () =>
        draft.on
          ? unwrap(
              await client.PUT('/api/v1/me/notification-quiet-hours', {
                body: {
                  startsAt: draft.startsAt,
                  endsAt: draft.endsAt,
                  timeZone: draft.timeZone,
                },
              }),
            )
          : unwrap(await client.DELETE('/api/v1/me/notification-quiet-hours')),
      {
        intent: draft.on
          ? `quiet-hours:${draft.startsAt}-${draft.endsAt}-${draft.timeZone}`
          : 'quiet-hours:off',
        refresh: [saved.refetch],
      },
    );
  }

  return (
    <Panel
      title="Quiet hours"
      description="Notification email waits until quiet hours end. Security and emergency email is always sent right away. In-app notifications and news and offers email are not affected."
    >
      <Stack>
        <Field
          label="Use quiet hours"
          layout="row"
          description={quietHoursSummary(stored)}
        >
          <Switch
            checked={draft.on}
            disabled={busy}
            onChange={(event) =>
              setDraft({ ...draft, on: event.target.checked })
            }
          />
        </Field>
        {draft.on ? (
          <Inline>
            <Field label="Start">
              <Input
                type="time"
                value={draft.startsAt}
                disabled={busy}
                onChange={(event) =>
                  setDraft({ ...draft, startsAt: event.target.value })
                }
              />
            </Field>
            <Field label="End">
              <Input
                type="time"
                value={draft.endsAt}
                disabled={busy}
                onChange={(event) =>
                  setDraft({ ...draft, endsAt: event.target.value })
                }
              />
            </Field>
            <TimeZoneField
              value={draft.timeZone}
              options={options}
              disabled={busy}
              onChange={(timeZone) => setDraft({ ...draft, timeZone })}
            />
          </Inline>
        ) : null}
        {problem ? <Notice tone="attention">{problem}</Notice> : null}
        <Inline>
          <Button
            type="button"
            disabled={
              busy || Boolean(problem) || !quietHoursChanged(draft, stored)
            }
            onClick={save}
          >
            Save quiet hours
          </Button>
        </Inline>
        {saved.error instanceof Error ? (
          <Notice tone="danger">
            Your quiet hours could not be loaded: {saved.error.message}
          </Notice>
        ) : null}
        <MutationNotice
          error={mutation.error}
          refreshError={mutation.refreshError}
          accepted={mutation.accepted ? 'Quiet hours saved.' : undefined}
        />
      </Stack>
    </Panel>
  );
}
