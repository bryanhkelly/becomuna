import {
  Button,
  Field,
  Inline,
  Notice,
  Panel,
  Select,
  Stack,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { requestErrorMessage } from '../lib/api-error.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

/** Idle limits offered to administrators, in minutes. The API accepts 5–1440. */
export const idleLimitChoices = [15, 30, 60, 120, 240, 480, 1440] as const;

export function idleLimitLabel(minutes: number | null): string {
  if (minutes === null) return 'No organization limit';
  if (minutes < 60) return `${minutes} minutes`;
  const hours = minutes / 60;
  return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}

/**
 * How long a sign-in may sit idle before it ends, for people with a role in
 * this organization on their own devices. Site-managed devices keep their own
 * shorter limit. When a person belongs to several organizations, the
 * strictest limit applies.
 */
export function OrganizationSessionPolicyPanel({
  organizationId,
}: {
  organizationId: string;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const policy = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:session-policy`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/session-policy',
          { signal, headers, params: { path: { organizationId } } },
        ),
      ),
  );
  const [draft, setDraft] = useState<string>();
  const save = useSdkMutation<{ idleTimeoutMinutes: number | null }>();
  const stored = policy.data?.idleTimeoutMinutes ?? null;
  const value = draft ?? (stored === null ? '' : String(stored));
  const next = value === '' ? null : Number(value);

  async function submit() {
    const accepted = await save.execute(
      async () =>
        unwrap(
          await client.PUT(
            '/api/v1/organizations/{organizationId}/session-policy',
            {
              headers,
              params: { path: { organizationId } },
              body: { idleTimeoutMinutes: next },
            },
          ),
        ),
      {
        intent: `session-policy:${organizationId}:${value}`,
        refresh: [() => policy.refetch()],
      },
    );
    if (accepted) setDraft(undefined);
  }

  return (
    <Panel
      title="Sign-in security"
      description="End sign-ins that sit idle. Applies to everyone with a role here; the strictest limit wins when someone belongs to several organizations."
    >
      <Stack>
        {policy.error !== undefined && !policy.data ? (
          <Notice tone="danger">
            {requestErrorMessage(
              policy.error,
              'The sign-in policy could not be read.',
            )}
          </Notice>
        ) : null}
        {save.error !== undefined ? (
          <Notice tone="danger">
            {requestErrorMessage(save.error, 'The limit could not be saved.')}
          </Notice>
        ) : save.accepted && draft === undefined ? (
          <Notice tone="success">
            Idle limit saved: {idleLimitLabel(stored)}.
          </Notice>
        ) : null}
        <Field label="Sign out after inactivity">
          <Select
            value={value}
            disabled={policy.loading || save.pending}
            onChange={(event) => setDraft(event.target.value)}
          >
            <option value="">{idleLimitLabel(null)}</option>
            {idleLimitChoices.map((minutes) => (
              <option key={minutes} value={String(minutes)}>
                {idleLimitLabel(minutes)}
              </option>
            ))}
          </Select>
        </Field>
        <Inline>
          <Button
            type="button"
            disabled={save.pending || draft === undefined || next === stored}
            onClick={() => void submit()}
          >
            Save idle limit
          </Button>
        </Inline>
      </Stack>
    </Panel>
  );
}
