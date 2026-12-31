import type { Sql } from '../../foundation/database.js';

export interface AnnouncementRow {
  announcement_id: string;
  class_id: string;
  author_person_id: string;
  author_name: string;
  title: string;
  body: string;
  published_at: Date;
  withdrawn_at: Date | null;
  can_manage: boolean;
}

export interface MyAnnouncementRow {
  announcement_id: string;
  class_id: string;
  class_title: string;
  author_person_id: string;
  author_name: string;
  title: string;
  body: string;
  published_at: Date;
  is_own: boolean;
  notification_id: string | null;
  unread: boolean;
}

export function myClassAnnouncements(
  sql: Sql,
  context: readonly [string, string],
  limit: number,
  after: string | null,
) {
  return sql.query<MyAnnouncementRow>(
    'SELECT * FROM becomuna_auth.list_my_class_announcements($1,$2,$3,$4)',
    [...context, limit, after],
  );
}

export function classAnnouncementAccess(sql: Sql, classId: string) {
  return sql.query<{ access: 'manage' | 'read' | null }>(
    'SELECT becomuna_auth.class_announcement_access($1) AS access',
    [classId],
  );
}

export function classAnnouncements(
  sql: Sql,
  classId: string,
  limit: number,
  before: string | null,
) {
  return sql.query<AnnouncementRow>(
    `SELECT announcement_id, class_id, author_person_id, author_name, title, body,
            published_at, withdrawn_at, can_manage
       FROM becomuna_auth.class_announcements_for($1, $2, $3::timestamptz)`,
    [classId, limit, before],
  );
}

export function postClassAnnouncement(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    classId: string;
    announcementId: string;
    title: string;
    body: string;
  },
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.post_class_announcement($1,$2,$3,$4,$5,$6) AS id',
    [
      input.sessionId,
      input.digest,
      input.classId,
      input.announcementId,
      input.title,
      input.body,
    ],
  );
}

export function scheduleClassAnnouncement(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    classId: string;
    announcementId: string;
    title: string;
    body: string;
    sendAt: string;
  },
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.schedule_class_announcement($1,$2,$3,$4,$5,$6,$7) AS id',
    [
      input.sessionId,
      input.digest,
      input.classId,
      input.announcementId,
      input.title,
      input.body,
      input.sendAt,
    ],
  );
}

/** The class's announcements whose time has not come. */
export function waitingClassAnnouncements(sql: Sql, classId: string) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.waiting_class_announcements($1) AS id',
    [classId],
  );
}

export function withdrawClassAnnouncement(
  sql: Sql,
  input: { sessionId: string; digest: string; announcementId: string },
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.withdraw_class_announcement($1,$2,$3) AS id',
    [input.sessionId, input.digest, input.announcementId],
  );
}

export interface AlertRow {
  alert_id: string;
  site_id: string | null;
  site_name: string | null;
  title: string;
  body: string;
  sent_at: Date;
  recipient_count: number | null;
}

export function organizationAlerts(
  sql: Sql,
  organizationId: string,
  limit: number,
) {
  return sql.query<AlertRow & { author_name: string }>(
    `SELECT alert_id, site_id, site_name, title, body, sent_at, recipient_count,
            author_name
       FROM becomuna_auth.organization_alerts_for($1, $2)`,
    [organizationId, limit],
  );
}

export function organizationAlert(sql: Sql, alertId: string) {
  return sql.query<
    AlertRow & { organization_id: string; organization_name: string }
  >(
    `SELECT alert_id, organization_id, organization_name, site_id, site_name,
            title, body, sent_at, recipient_count
       FROM becomuna_auth.organization_alert($1)`,
    [alertId],
  );
}

export function sendOrganizationAlert(
  sql: Sql,
  input: {
    sessionId: string;
    digest: string;
    organizationId: string;
    siteId: string | null;
    alertId: string;
    title: string;
    body: string;
  },
) {
  return sql.query<{ id: string }>(
    'SELECT becomuna_auth.send_organization_alert($1,$2,$3,$4,$5,$6,$7) AS id',
    [
      input.sessionId,
      input.digest,
      input.organizationId,
      input.siteId,
      input.alertId,
      input.title,
      input.body,
    ],
  );
}
