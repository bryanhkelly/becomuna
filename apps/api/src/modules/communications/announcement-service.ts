import type { Database } from '../../foundation/database.js';
import { withAttributedPrincipal as withActor } from '../../foundation/context.js';
import { ApiError, requireMutationReceipt } from '../../foundation/errors.js';
import { instant, pageInput, pageOf } from '../../foundation/http.js';
import { deterministicId } from '../../foundation/identity.js';
import * as repository from './announcement-repository.js';

export type AnnouncementInput = {
  title: string;
  body: string;
  idempotencyKey: string;
};
export type ClassAnnouncementInput = AnnouncementInput & { sendAt?: string };
export type AlertInput = AnnouncementInput & { siteId?: string };

function receipt(rows: { id: string }[], expected: string) {
  requireMutationReceipt(rows[0]?.id, expected, {
    exact: true,
    failure: new ApiError(503, 'unavailable', 'Receipt unavailable.'),
  });
}

function announcement(
  row: repository.AnnouncementRow,
  waiting: ReadonlySet<string>,
) {
  return {
    announcementId: row.announcement_id,
    classId: row.class_id,
    authorPersonId: row.author_person_id,
    authorName: row.author_name,
    title: row.title,
    body: row.body,
    publishedAt: instant(row.published_at) ?? '',
    withdrawnAt: instant(row.withdrawn_at),
    waiting: waiting.has(row.announcement_id),
    canManage: row.can_manage,
  };
}

function alert(row: repository.AlertRow) {
  return {
    alertId: row.alert_id,
    siteId: row.site_id,
    siteName: row.site_name,
    title: row.title,
    body: row.body,
    sentAt: instant(row.sent_at) ?? '',
    recipientCount: row.recipient_count,
  };
}

/**
 * Class announcements from a class's teachers and organization
 * administrators, and urgent school-family alerts from administrators. The
 * database decides who may post, who is notified and who may read.
 */
export function createAnnouncementService(database: Database) {
  return {
    /** Received or written by the reader, across their classes. */
    mine(credential: string, query: { limit?: number; cursor?: string }) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, fetchLimit, after } = pageInput(query);
        const { rows } = await repository.myClassAnnouncements(
          sql,
          [principal.sessionId, principal.digest],
          fetchLimit,
          after,
        );
        return pageOf(
          rows.map((row) => ({
            announcementId: row.announcement_id,
            classId: row.class_id,
            classTitle: row.class_title,
            authorPersonId: row.author_person_id,
            authorName: row.author_name,
            title: row.title,
            body: row.body,
            publishedAt: instant(row.published_at),
            isOwn: row.is_own,
            notificationId: row.notification_id,
            unread: row.unread,
          })),
          limit,
          (row) => row.announcementId,
        );
      });
    },

    classAnnouncements(
      credential: string,
      classId: string,
      query: { limit?: number; before?: string },
    ) {
      return withActor(database, credential, true, async (sql) => {
        const access = (await repository.classAnnouncementAccess(sql, classId))
          .rows[0]?.access;
        if (!access) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        const limit = Math.min(Math.max(query.limit ?? 50, 1), 100);
        const rows = (
          await repository.classAnnouncements(
            sql,
            classId,
            limit,
            query.before ?? null,
          )
        ).rows;
        const canPost = access === 'manage';
        const waiting = new Set(
          canPost
            ? (
                await repository.waitingClassAnnouncements(sql, classId)
              ).rows.map((row) => row.id)
            : [],
        );
        return {
          items: rows.map((row) => announcement(row, waiting)),
          canPost,
        };
      });
    },

    postClassAnnouncement(
      credential: string,
      classId: string,
      body: ClassAnnouncementInput,
    ) {
      return withActor(database, credential, false, async (sql, principal) => {
        const announcementId = deterministicId([
          'class-announcement',
          principal.actorPersonId,
          classId,
          body.idempotencyKey,
        ]);
        const input = {
          sessionId: principal.sessionId,
          digest: principal.digest,
          classId,
          announcementId,
          title: body.title,
          body: body.body,
        };
        const result = body.sendAt
          ? await repository.scheduleClassAnnouncement(sql, {
              ...input,
              sendAt: body.sendAt,
            })
          : await repository.postClassAnnouncement(sql, input);
        receipt(result.rows, announcementId);
        return { announcementId };
      });
    },

    withdrawClassAnnouncement(credential: string, announcementId: string) {
      return withActor(database, credential, false, async (sql, principal) => {
        const result = await repository.withdrawClassAnnouncement(sql, {
          sessionId: principal.sessionId,
          digest: principal.digest,
          announcementId,
        });
        receipt(result.rows, announcementId);
        return { announcementId, state: 'withdrawn' as const };
      });
    },

    organizationAlerts(credential: string, organizationId: string) {
      return withActor(
        database,
        credential,
        true,
        async (sql) => ({
          items: (
            await repository.organizationAlerts(sql, organizationId, 50)
          ).rows.map((row) => ({ ...alert(row), authorName: row.author_name })),
        }),
        organizationId,
      );
    },

    organizationAlert(credential: string, alertId: string) {
      return withActor(database, credential, true, async (sql) => {
        const row = (await repository.organizationAlert(sql, alertId)).rows[0];
        if (!row) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        return {
          ...alert(row),
          organizationId: row.organization_id,
          organizationName: row.organization_name,
        };
      });
    },

    sendOrganizationAlert(
      credential: string,
      organizationId: string,
      body: AlertInput,
    ) {
      return withActor(
        database,
        credential,
        false,
        async (sql, principal) => {
          const alertId = deterministicId([
            'organization-alert',
            principal.actorPersonId,
            organizationId,
            body.idempotencyKey,
          ]);
          const result = await repository.sendOrganizationAlert(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            organizationId,
            siteId: body.siteId ?? null,
            alertId,
            title: body.title,
            body: body.body,
          });
          receipt(result.rows, alertId);
          return { alertId };
        },
        organizationId,
      );
    },
  };
}
