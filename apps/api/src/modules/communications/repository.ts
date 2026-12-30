import type { QueryResultRow } from 'pg';
import type { Sql } from '../../foundation/database.js';

export interface NotificationRow extends QueryResultRow {
  id: string;
  kind: string;
  state: 'unread' | 'read' | 'archived';
  payload: Record<string, unknown>;
  created_at: Date;
  snoozed_until: Date | null;
  muted: boolean;
}

/** Which part of the feed to read; a snoozed notice is in no other part. */
export type NotificationView = 'all' | 'unread' | 'snoozed';

/** Only restricted becomuna_auth functions; never query notification tables as app. */
export function listNotifications(
  sql: Sql,
  limit: number,
  before: string | null,
  view: NotificationView,
) {
  // Newest first by created_at, then id; the cursor is the last id returned.
  return sql.query<NotificationRow>(
    `SELECT id, kind, state, payload, created_at, snoozed_until, muted
       FROM becomuna_auth.my_notification_feed($1, $2, $3, $4)`,
    [limit, before, view === 'unread', view === 'snoozed'],
  );
}

/** One of the reader's own notifications; no row for anyone else's. */
export function notificationById(sql: Sql, notificationId: string) {
  return sql.query<NotificationRow>(
    `SELECT id, kind, state, payload, created_at, snoozed_until, muted
       FROM becomuna_auth.my_notification_feed(1, NULL, false, false, $1)`,
    [notificationId],
  );
}

export function snoozeNotification(
  sql: Sql,
  notificationId: string,
  until: string | null,
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.snooze_my_notification($1, $2) AS id`,
    [notificationId, until],
  );
}

export type MuteKind = 'conversation' | 'class';

export function notificationMutes(sql: Sql) {
  return sql.query<{
    subject_kind: MuteKind;
    subject_id: string;
    title: string | null;
    created_at: Date;
  }>(
    `SELECT subject_kind, subject_id, title, created_at
       FROM becomuna_auth.my_notification_mutes()`,
  );
}

export function setNotificationMute(
  sql: Sql,
  kind: MuteKind,
  subjectId: string,
  muted: boolean,
) {
  return sql.query<{ muted: boolean }>(
    `SELECT becomuna_auth.set_my_notification_mute($1, $2, $3) AS muted`,
    [kind, subjectId, muted],
  );
}

export function unreadNotificationCount(sql: Sql) {
  return sql.query<{ unread: number }>(
    `SELECT becomuna_auth.my_unread_notification_count() AS unread`,
  );
}

export function markRead(sql: Sql, notificationId: string) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.mark_my_notification_read($1) AS id`,
    [notificationId],
  );
}

export function setNotificationState(
  sql: Sql,
  notificationId: string,
  state: 'read' | 'unread' | 'archived',
) {
  return sql.query<{ id: string }>(
    `SELECT becomuna_auth.set_my_notification_state($1, $2) AS id`,
    [notificationId, state],
  );
}

export function markAllRead(sql: Sql, through: string | null) {
  return sql.query<{ read: number }>(
    `SELECT becomuna_auth.mark_all_my_notifications_read($1) AS read`,
    [through],
  );
}

/** Public: the unsubscribe token is the only authority. */
export function unsubscribeCampaignRecipient(sql: Sql, token: string) {
  return sql.query<{ organization_name: string }>(
    `SELECT organization_name
       FROM becomuna_auth.unsubscribe_campaign_recipient($1)`,
    [token],
  );
}

/** Public: turns off the one email choice that sent a notification email. */
export function stopEventInvitationEmail(sql: Sql, token: string) {
  return sql.query<{ stopped: boolean }>(
    `SELECT becomuna_auth.block_calendar_guest_email($1) AS stopped`,
    [token],
  );
}

export function unsubscribeNotificationEmail(sql: Sql, token: string) {
  return sql.query<{ choice: string }>(
    `SELECT choice FROM becomuna_auth.unsubscribe_notification_email($1)`,
    [token],
  );
}

export interface CampaignRow extends QueryResultRow {
  id: string;
  owner_id: string;
  sender_id: string;
  title: string;
  state: 'draft' | 'scheduled' | 'sending' | 'completed' | 'cancelled';
  scheduled_at: Date | null;
  created_at: Date;
}

export function createDraftCampaign(
  sql: Sql,
  input: {
    organizationId: string;
    campaignId: string;
    senderId: string;
    title: string;
  },
) {
  return sql.query<{ campaign_id: string; campaign_state: string }>(
    `SELECT campaign_id, campaign_state
       FROM becomuna_auth.create_draft_campaign($1, $2, $3, $4)`,
    [input.organizationId, input.campaignId, input.senderId, input.title],
  );
}

export function listCampaigns(
  sql: Sql,
  organizationId: string,
  limit: number,
  after: string | null,
) {
  return sql.query<CampaignRow>(
    `SELECT id, owner_id, sender_id, title, state, scheduled_at, created_at
       FROM becomuna_auth.organization_campaigns($1, $2, $3)`,
    [organizationId, limit, after],
  );
}

export function campaignDetail(
  sql: Sql,
  organizationId: string,
  campaignId: string,
) {
  return sql.query<CampaignRow>(
    `SELECT id, owner_id, sender_id, title, state, scheduled_at, created_at
       FROM becomuna_auth.organization_campaign_detail($1, $2)`,
    [organizationId, campaignId],
  );
}

export interface CampaignMessageRow extends QueryResultRow {
  id: string;
  revision: number;
  subject: string;
  body_text: string;
  published_at: Date | null;
}

export function appendCampaignMessage(
  sql: Sql,
  input: {
    organizationId: string;
    campaignId: string;
    id: string;
    revision: number;
    subject: string;
    bodyText: string;
  },
) {
  return sql.query<CampaignMessageRow>(
    `SELECT id, revision, subject, body_text, published_at
       FROM becomuna_auth.append_campaign_message_version($1,$2,$3,$4,$5,$6)`,
    [
      input.organizationId,
      input.campaignId,
      input.id,
      input.revision,
      input.subject,
      input.bodyText,
    ],
  );
}

export function readCampaignMessage(
  sql: Sql,
  organizationId: string,
  campaignId: string,
) {
  return sql.query<CampaignMessageRow>(
    `SELECT id, revision, subject, body_text, published_at
       FROM becomuna_auth.read_campaign_message_version($1,$2)`,
    [organizationId, campaignId],
  );
}

export function scheduleCampaignFromList(
  sql: Sql,
  input: {
    organizationId: string;
    campaignId: string;
    listId: string;
    scheduledAt: string;
  },
) {
  return sql.query<{
    campaign_id: string;
    campaign_state: string;
    recipient_count: number;
  }>(
    `SELECT campaign_id, campaign_state, recipient_count
       FROM becomuna_auth.schedule_campaign_from_list($1, $2, $3, $4)`,
    [input.organizationId, input.campaignId, input.listId, input.scheduledAt],
  );
}

export function cancelCampaign(
  sql: Sql,
  organizationId: string,
  campaignId: string,
) {
  return sql.query<{ campaign_id: string; campaign_state: string }>(
    `SELECT campaign_id, campaign_state
       FROM becomuna_auth.cancel_draft_or_scheduled_campaign($1, $2)`,
    [organizationId, campaignId],
  );
}

export function prepareCampaignDelivery(
  sql: Sql,
  input: {
    organizationId: string;
    campaignId: string;
    recipientId: string;
    deliveryId: string;
  },
) {
  return sql.query<{ delivery_id: string; delivery_state: string }>(
    `SELECT delivery_id, delivery_state
       FROM becomuna_auth.prepare_campaign_delivery_intent($1,$2,$3,$4)`,
    [
      input.organizationId,
      input.campaignId,
      input.recipientId,
      input.deliveryId,
    ],
  );
}

export interface QuietHoursRow {
  starts_at: string;
  ends_at: string;
  time_zone: string;
  updated_at: Date;
}

export function myQuietHours(sql: Sql) {
  return sql.query<QuietHoursRow>(
    'SELECT * FROM becomuna_auth.my_notification_quiet_hours()',
  );
}

export function setQuietHours(
  sql: Sql,
  startsAt: string,
  endsAt: string,
  timeZone: string,
) {
  return sql.query<{ id: string | null }>(
    'SELECT becomuna_auth.set_my_notification_quiet_hours($1::time, $2::time, $3) AS id',
    [startsAt, endsAt, timeZone],
  );
}

export function clearQuietHours(sql: Sql) {
  return sql.query<{ cleared: boolean }>(
    'SELECT becomuna_auth.clear_my_notification_quiet_hours() AS cleared',
  );
}

export interface DigestScheduleRow {
  cadence: 'daily' | 'weekly';
  send_at: string;
  weekday: number | null;
  time_zone: string;
  updated_at: Date;
}

export function myDigestSchedule(sql: Sql) {
  return sql.query<DigestScheduleRow>(
    'SELECT * FROM becomuna_auth.my_notification_digest()',
  );
}

export function setDigestSchedule(
  sql: Sql,
  cadence: string,
  sendAt: string,
  weekday: number | null,
  timeZone: string,
) {
  return sql.query<{ id: string | null }>(
    'SELECT becomuna_auth.set_my_notification_digest($1, $2::time, $3::smallint, $4) AS id',
    [cadence, sendAt, weekday, timeZone],
  );
}

export function clearDigestSchedule(sql: Sql) {
  return sql.query<{ cleared: boolean }>(
    'SELECT becomuna_auth.clear_my_notification_digest() AS cleared',
  );
}
