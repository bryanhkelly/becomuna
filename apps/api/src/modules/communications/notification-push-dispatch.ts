import { randomUUID } from 'node:crypto';
import type { Database } from '../../foundation/database.js';
import {
  isBrowserPushEndpoint,
  pushOutcome,
  pushRequest,
  type PushOutcome,
  type PushRequest,
  type WebPushSettings,
} from './web-push.js';

/** Sends one request to a push service and returns its HTTP status. */
export type PushTransport = (request: PushRequest) => Promise<number>;

export const fetchPushTransport: PushTransport = async (request) => {
  // A subscription saved before endpoints were restricted is never posted
  // to; answering as gone removes it.
  if (!isBrowserPushEndpoint(request.endpoint)) return 410;
  const response = await fetch(request.endpoint, {
    method: 'POST',
    headers: request.headers,
    body: request.body,
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  await response.body?.cancel();
  return response.status;
};

interface PushMessageRow {
  notification_id: string;
  kind: string;
  payload: Record<string, unknown>;
  message_class: string;
  title: string;
  urgency: 'high' | 'normal' | 'low';
  ttl_seconds: number;
  subscriptions: {
    subscriptionId: string;
    endpoint: string;
    p256dh: string;
    auth: string;
  }[];
  /** Set only for a person who turned previews on; absent before 0249. */
  preview?: string | null;
}

const bodyByClass: Record<string, string> = {
  security: 'Review it in your account security settings.',
  emergency: 'Open Becomuna to read this urgent notice.',
  action_required: 'Open Becomuna to see what needs your attention.',
  activity: 'Open Becomuna to see it.',
};

/** In-app path a push opens. The route itself enforces access. */
export function pushDestination(payload: Record<string, unknown>): string {
  const text = (key: string) =>
    typeof payload[key] === 'string' ? payload[key] : undefined;
  const alertId = text('alertId');
  if (payload['source'] === 'organization_alert' && alertId) {
    return `/alerts/${encodeURIComponent(alertId)}`;
  }
  const classId = text('classId');
  if (payload['source'] === 'class_announcement' && classId) {
    return `/classes/${encodeURIComponent(classId)}/announcements`;
  }
  const threadId = text('threadId');
  if (payload['source'] === 'private_message' && threadId) {
    return `/messages?${new URLSearchParams({ thread: threadId }).toString()}`;
  }
  if (payload['source'] === 'private_class_message' && threadId && classId) {
    return `/messages?${new URLSearchParams({ classId, thread: threadId }).toString()}`;
  }
  return '/notifications';
}

/**
 * What the service worker shows: the title, which may name a sender, and the
 * start of the text only for a person who turned previews on.
 */
export function pushPayload(message: {
  notificationId: string;
  messageClass: string;
  title: string;
  payload: Record<string, unknown>;
  preview?: string | null;
}) {
  return {
    notificationId: message.notificationId,
    title: message.title,
    body:
      message.preview ||
      (bodyByClass[message.messageClass] ?? bodyByClass['activity']),
    url: pushDestination(message.payload),
    tag: message.notificationId,
  };
}

export interface PushDispatchResult {
  claimed: number;
  sent: number;
  retried: number;
  failed: number;
  closed: number;
  unrecorded: number;
  stopped: boolean;
}

/**
 * The push pass of the communications worker: lease a push, read its message
 * and browsers, send to each browser, and record what each push service said.
 * Every step is its own transaction, so a send is never inside a database
 * transaction. An outcome that cannot be recorded stops the pass.
 */
export async function dispatchNotificationPushes(
  database: Database,
  settings: WebPushSettings,
  limit: number,
  transport: PushTransport = fetchPushTransport,
): Promise<PushDispatchResult> {
  const result: PushDispatchResult = {
    claimed: 0,
    sent: 0,
    retried: 0,
    failed: 0,
    closed: 0,
    unrecorded: 0,
    stopped: false,
  };
  for (let index = 0; index < limit; index += 1) {
    const claim = await database.run({ readOnly: false }, async (sql) => {
      const rows = await sql.query<{ delivery_id: string; claim_id: string }>(
        'SELECT delivery_id, claim_id FROM becomuna_auth.claim_notification_push($1)',
        [randomUUID()],
      );
      return rows.rows[0];
    });
    if (!claim) break;
    result.claimed += 1;
    const message = await database.run({ readOnly: false }, async (sql) => {
      const rows = await sql.query<PushMessageRow>(
        'SELECT * FROM becomuna_auth.notification_push_message($1, $2)',
        [claim.delivery_id, claim.claim_id],
      );
      return rows.rows[0];
    });
    if (!message) {
      result.closed += 1;
      continue;
    }
    const payload = pushPayload({
      notificationId: message.notification_id,
      messageClass: message.message_class,
      title: message.title,
      payload: message.payload,
      preview: message.preview ?? null,
    });
    const outcomes: {
      subscriptionId: string;
      outcome: PushOutcome;
      status: number | null;
    }[] = [];
    for (const subscription of message.subscriptions) {
      let status: number | null = null;
      let outcome: PushOutcome = 'failed';
      try {
        status = await transport(
          pushRequest(settings, subscription, payload, {
            ttlSeconds: message.ttl_seconds,
            urgency: message.urgency,
            topic: message.notification_id.replaceAll('-', ''),
          }),
        );
        outcome = pushOutcome(status);
      } catch {
        outcome = 'failed';
      }
      outcomes.push({
        subscriptionId: subscription.subscriptionId,
        outcome,
        status,
      });
    }
    try {
      const state = await database.run({ readOnly: false }, async (sql) => {
        const rows = await sql.query<{ state: string }>(
          'SELECT becomuna_auth.record_notification_push_outcome($1, $2, $3::jsonb) AS state',
          [claim.delivery_id, claim.claim_id, JSON.stringify(outcomes)],
        );
        return rows.rows[0]?.state;
      });
      if (state === 'sent') result.sent += 1;
      else if (state === 'queued') result.retried += 1;
      else result.failed += 1;
    } catch {
      result.unrecorded += 1;
      result.stopped = true;
      break;
    }
  }
  return result;
}
