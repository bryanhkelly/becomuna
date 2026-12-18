import { Button, Inline, Notice, Panel, Stack } from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { useState } from 'react';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { idleLimitLabel } from './organization-session-policy-panel.js';

export type OrganizationSecurityEvent =
  paths['/api/v1/organizations/{organizationId}/security-events']['get']['responses'][200]['content']['application/json']['items'][number];

const pageSize = 25;

function sessions(count: number | null) {
  const value = count ?? 0;
  return `${value} ${value === 1 ? 'session' : 'sessions'}`;
}

/** One plain sentence for an organization security event. */
export function securityEventSentence(
  event: OrganizationSecurityEvent,
): string {
  const actor = event.actor?.name || 'Someone';
  const subject = event.subject?.name || 'A person';
  switch (event.action) {
    case 'organization.session_policy.changed':
      return event.idleTimeoutMinutes === null
        ? `${actor} removed the idle limit.`
        : `${actor} set the idle limit to ${idleLimitLabel(event.idleTimeoutMinutes)}.`;
    case 'organization.person.signed_out':
      return `${actor} signed ${subject} out of ${sessions(event.revokedCount)}.`;
    case 'account.sign_in.new_device':
      return `${subject} signed in on a new device.`;
    case 'account.sign_in.reported_unrecognized':
      return `${subject} reported a sign-in they did not recognize; ${sessions(event.revokedCount)} signed out.`;
    case 'account.sign_in_device.forgotten':
      return `${subject} forgot a device; ${sessions(event.revokedCount)} signed out.`;
  }
}

/**
 * Account security events for this organization's administrators: idle limit
 * changes, administrator sign-outs and the security events of people they
 * manage here. Names, times and counts only; never devices or activity.
 */
export function OrganizationSecurityEventsPanel({
  organizationId,
}: {
  organizationId: string;
}) {
  const { client, scopeKey } = useScopedSdk();
  const [pages, setPages] = useState(1);
  const headers = { 'x-becomuna-organization': organizationId };
  const history = useSdkQuery(
    `${scopeKey}:organization:${organizationId}:security-events:${pages}`,
    async (signal) => {
      const items: OrganizationSecurityEvent[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < pages; page += 1) {
        const result = unwrap(
          await client.GET(
            '/api/v1/organizations/{organizationId}/security-events',
            {
              signal,
              headers,
              params: {
                path: { organizationId },
                query: { limit: pageSize, ...(cursor ? { cursor } : {}) },
              },
            },
          ),
        );
        items.push(...result.items);
        cursor = result.nextCursor ?? undefined;
        if (!cursor) break;
      }
      return { items, more: Boolean(cursor) };
    },
  );
  const items = history.data?.items ?? [];
  return (
    <Panel
      title="Security history"
      description="Sign-in alerts, sign-outs and idle limit changes for people you manage in this organization."
    >
      <Stack>
        {history.data === undefined && history.loading ? (
          <p>Loading security history.</p>
        ) : history.data === undefined && history.error !== undefined ? (
          <Notice tone="danger">
            {history.error instanceof Error && history.error.message
              ? history.error.message
              : 'Security history could not be loaded.'}
          </Notice>
        ) : items.length === 0 ? (
          <p>No security events are recorded yet.</p>
        ) : (
          <ul className="workspace-list">
            {items.map((event) => (
              <li key={event.id}>
                {securityEventSentence(event)}{' '}
                <time dateTime={event.occurredAt}>
                  {formatDateTime(event.occurredAt)}
                </time>
              </li>
            ))}
          </ul>
        )}
        {history.data?.more ? (
          <Inline>
            <Button
              type="button"
              variant="outline"
              disabled={history.loading}
              onClick={() => setPages((count) => count + 1)}
            >
              Show older events
            </Button>
          </Inline>
        ) : null}
      </Stack>
    </Panel>
  );
}
