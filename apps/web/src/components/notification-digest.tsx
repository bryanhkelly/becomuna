import {
  Button,
  Field,
  Inline,
  Input,
  Notice,
  Panel,
  Select,
  Stack,
  TimeZoneField,
} from '@becomuna/brentwood';
import { useEffect, useMemo, useState } from 'react';
import { unwrap } from '../lib/api.js';
import { viewerTimeZone } from '../lib/format.js';
import {
  digestBody,
  digestChanged,
  digestDraft,
  digestModes,
  digestProblem,
  digestSummary,
  digestWeekdays,
  isDigestMode,
  type DigestDraft,
} from '../lib/notification-digest.js';
import { quietHoursTimeZoneOptions } from '../lib/notification-quiet-hours.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { MutationNotice } from './mutation-notice.js';

/**
 * Update email (grades, feedback and messages) one at a time or as a daily
 * or weekly summary. Email that needs attention, receipts and records, and
 * security email are always sent right away.
 */
export function NotificationDigest() {
  const { client, scopeKey } = useScopedSdk();
  const saved = useSdkQuery(`${scopeKey}:notification-digest`, async (signal) =>
    unwrap(await client.GET('/api/v1/me/notification-digest', { signal })),
  );
  const stored = saved.data?.digest ?? null;
  const viewerZone = viewerTimeZone();
  const [draft, setDraft] = useState<DigestDraft>(() =>
    digestDraft(null, viewerZone),
  );
  useEffect(() => {
    if (saved.data) setDraft(digestDraft(saved.data.digest, viewerZone));
  }, [saved.data, viewerZone]);
  const options = useMemo(
    () => quietHoursTimeZoneOptions(draft.timeZone, viewerZone),
    [draft.timeZone, viewerZone],
  );
  const mutation = useSdkMutation<unknown>();
  const problem = digestProblem(draft);
  const busy = saved.loading || mutation.pending || !saved.data;

  function save() {
    if (problem) return;
    const body = digestBody(draft);
    void mutation.execute(
      async () =>
        body
          ? unwrap(await client.PUT('/api/v1/me/notification-digest', { body }))
          : unwrap(await client.DELETE('/api/v1/me/notification-digest')),
      {
        intent: body
          ? `digest:${body.cadence}-${body.sendAt}-${body.weekday ?? ''}-${body.timeZone}`
          : 'digest:off',
        refresh: [saved.refetch],
      },
    );
  }

  return (
    <Panel
      title="Email summary"
      description="Get update email (learning updates and messages) as one summary instead of one email each. Email that needs your attention, receipts and records, and security email are always sent right away."
    >
      <Stack>
        <Field label="Update email" description={digestSummary(stored)}>
          <Select
            value={draft.mode}
            disabled={busy}
            onChange={(event) => {
              const mode = event.target.value;
              if (isDigestMode(mode)) setDraft({ ...draft, mode });
            }}
          >
            {digestModes.map((mode) => (
              <option key={mode.value} value={mode.value}>
                {mode.label}
              </option>
            ))}
          </Select>
        </Field>
        {draft.mode === 'immediate' ? null : (
          <Inline>
            {draft.mode === 'weekly' ? (
              <Field label="Day">
                <Select
                  value={String(draft.weekday)}
                  disabled={busy}
                  onChange={(event) =>
                    setDraft({ ...draft, weekday: Number(event.target.value) })
                  }
                >
                  {digestWeekdays.map((weekday) => (
                    <option key={weekday.value} value={weekday.value}>
                      {weekday.label}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            <Field label="Time">
              <Input
                type="time"
                value={draft.sendAt}
                disabled={busy}
                onChange={(event) =>
                  setDraft({ ...draft, sendAt: event.target.value })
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
        )}
        {problem ? <Notice tone="attention">{problem}</Notice> : null}
        <Inline>
          <Button
            type="button"
            disabled={busy || Boolean(problem) || !digestChanged(draft, stored)}
            onClick={save}
          >
            Save email summary
          </Button>
        </Inline>
        {saved.error instanceof Error ? (
          <Notice tone="danger">
            Your email summary setting could not be loaded:{' '}
            {saved.error.message}
          </Notice>
        ) : null}
        <MutationNotice
          error={mutation.error}
          refreshError={mutation.refreshError}
          accepted={mutation.accepted ? 'Email summary saved.' : undefined}
        />
      </Stack>
    </Panel>
  );
}
