import type { Database, Sql } from '../../foundation/database.js';
import {
  ApiError,
  requireMutationReceipt,
  requireMutationRowReceipt,
  requireVisibleResult,
} from '../../foundation/errors.js';
import {
  type Principal,
  withAttributedPrincipal,
  withCommandAttributionBoundary,
  withSessionPrincipal,
  withSessionSql,
} from '../../foundation/context.js';
import { instant, pageOf, pageInput } from '../../foundation/http.js';
import { notificationContexts } from './notification-context.js';
import * as repository from './repository.js';

/**
 * Conference booking notifications use booking+recipient identity to deduplicate.
 * The database must validate the booking and recipient independently. No external
 * delivery/acceptance is claimed by materializing a feed notification.
 */
function quietHoursOf(row: repository.QuietHoursRow | undefined) {
  return {
    quietHours: row
      ? {
          startsAt: row.starts_at,
          endsAt: row.ends_at,
          timeZone: row.time_zone,
          updatedAt: instant(row.updated_at),
        }
      : null,
  };
}

function digestOf(row: repository.DigestScheduleRow | undefined) {
  return {
    digest: row
      ? {
          cadence: row.cadence,
          sendAt: row.send_at,
          weekday: row.weekday,
          timeZone: row.time_zone,
          updatedAt: instant(row.updated_at),
        }
      : null,
  };
}

export interface DigestScheduleInput {
  cadence: 'daily' | 'weekly';
  sendAt: string;
  weekday?: number;
  timeZone: string;
}

/** Feed rows with the names and pages their reader may know now. */
async function presented(
  sql: Sql,
  principal: Principal,
  rows: repository.NotificationRow[],
) {
  const contexts = await notificationContexts(sql, principal, rows);
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    state: row.state,
    payload: row.payload,
    context: contexts.get(row.id) ?? {},
    createdAt: instant(row.created_at),
    snoozedUntil: row.snoozed_until ? instant(row.snoozed_until) : null,
    muted: row.muted,
  }));
}

export function createCommunicationsService(database: Database) {
  return {
    /** The person's own summary schedule; null when activity email is sent one at a time. */
    digestSchedule(credential: string) {
      return withSessionSql(database, credential, true, async (sql) =>
        digestOf((await repository.myDigestSchedule(sql)).rows[0]),
      );
    },
    setDigestSchedule(credential: string, body: DigestScheduleInput) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql) => {
          const weekday = body.weekday ?? null;
          const saved = await repository.setDigestSchedule(
            sql,
            body.cadence,
            body.sendAt,
            weekday,
            body.timeZone,
          );
          const readback = (await repository.myDigestSchedule(sql)).rows[0];
          if (
            !saved.rows[0]?.id ||
            readback?.cadence !== body.cadence ||
            readback.send_at !== body.sendAt ||
            readback.weekday !== weekday ||
            readback.time_zone !== body.timeZone
          ) {
            throw new ApiError(
              503,
              'unavailable',
              'The summary schedule could not be verified.',
            );
          }
          return digestOf(readback);
        },
      );
    },
    clearDigestSchedule(credential: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql) => {
          await repository.clearDigestSchedule(sql);
          if ((await repository.myDigestSchedule(sql)).rows[0]) {
            throw new ApiError(
              503,
              'unavailable',
              'The summary schedule could not be verified.',
            );
          }
          return digestOf(undefined);
        },
      );
    },
    /** The person's own quiet hours; null when none are set. */
    quietHours(credential: string) {
      return withSessionSql(database, credential, true, async (sql) =>
        quietHoursOf((await repository.myQuietHours(sql)).rows[0]),
      );
    },
    setQuietHours(
      credential: string,
      body: { startsAt: string; endsAt: string; timeZone: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql) => {
          const saved = await repository.setQuietHours(
            sql,
            body.startsAt,
            body.endsAt,
            body.timeZone,
          );
          const readback = (await repository.myQuietHours(sql)).rows[0];
          if (
            !saved.rows[0]?.id ||
            readback?.starts_at !== body.startsAt ||
            readback.ends_at !== body.endsAt ||
            readback.time_zone !== body.timeZone
          ) {
            throw new ApiError(
              503,
              'unavailable',
              'The quiet hours could not be verified.',
            );
          }
          return quietHoursOf(readback);
        },
      );
    },
    clearQuietHours(credential: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql) => {
          await repository.clearQuietHours(sql);
          const readback = (await repository.myQuietHours(sql)).rows[0];
          if (readback) {
            throw new ApiError(
              503,
              'unavailable',
              'The quiet hours could not be verified.',
            );
          }
          return quietHoursOf(undefined);
        },
      );
    },
    list(
      credential: string,
      query: {
        limit?: number;
        cursor?: string;
        state?: 'unread' | 'snoozed';
      },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      // A personal feed needs only the session; it never selects a workspace.
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const result = await repository.listNotifications(
            sql,
            fetchLimit,
            after,
            query.state ?? 'all',
          );
          const page = pageOf(result.rows, limit, (row) => row.id);
          return {
            items: await presented(sql, principal, page.items),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    /** One of the person's own notifications, as an email or push opens it. */
    get(credential: string, notificationId: string) {
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          const { rows } = await repository.notificationById(
            sql,
            notificationId,
          );
          const [item] = await presented(sql, principal, rows);
          if (!item)
            throw new ApiError(
              404,
              'not_found',
              'This notification was not found.',
            );
          return item;
        },
      );
    },
    snooze(credential: string, notificationId: string, until: string | null) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql) => {
          const result = await repository.snoozeNotification(
            sql,
            notificationId,
            until,
          );
          requireMutationReceipt(result.rows[0]?.id, notificationId, {
            failure: new ApiError(
              503,
              'unavailable',
              'The notification state could not be verified.',
            ),
          });
          return { notificationId, snoozedUntil: until };
        },
      );
    },
    mutes(credential: string) {
      return withSessionSql(database, credential, true, async (sql) => ({
        items: (await repository.notificationMutes(sql)).rows.map((row) => ({
          kind: row.subject_kind,
          subjectId: row.subject_id,
          title: row.title,
          mutedAt: instant(row.created_at),
        })),
      }));
    },
    setMute(
      credential: string,
      kind: repository.MuteKind,
      subjectId: string,
      muted: boolean,
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql) => {
          const result = await repository.setNotificationMute(
            sql,
            kind,
            subjectId,
            muted,
          );
          if (result.rows[0]?.muted !== muted)
            throw new ApiError(
              503,
              'unavailable',
              'The mute could not be verified.',
            );
          return { kind, subjectId, muted };
        },
      );
    },
    summary(credential: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const result = await repository.unreadNotificationCount(sql);
        return { unread: Number(result.rows[0]?.unread ?? 0) };
      });
    },
    markRead(credential: string, notificationId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql) => {
          const result = await repository.markRead(sql, notificationId);
          requireMutationReceipt(result.rows[0]?.id, notificationId, {
            failure: new ApiError(
              503,
              'unavailable',
              'The notification state could not be verified.',
            ),
          });
          return { notificationId, state: 'read' as const };
        },
      );
    },
    setState(
      credential: string,
      notificationId: string,
      state: 'unread' | 'archived',
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql) => {
          const result = await repository.setNotificationState(
            sql,
            notificationId,
            state,
          );
          requireMutationReceipt(result.rows[0]?.id, notificationId, {
            failure: new ApiError(
              503,
              'unavailable',
              'The notification state could not be verified.',
            ),
          });
          return { notificationId, state };
        },
      );
    },
    markAllRead(credential: string, body: { through?: string }) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql) => {
          const result = await repository.markAllRead(
            sql,
            body.through ?? null,
          );
          return { read: Number(result.rows[0]?.read ?? 0) };
        },
      );
    },
    /** Public unsubscribe from one organization's campaign email. */
    unsubscribe(token: string) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await repository.unsubscribeCampaignRecipient(
          sql,
          token,
        );
        const row = result.rows[0];
        if (!row) {
          throw new ApiError(
            404,
            'not_found',
            'This unsubscribe link is not valid.',
          );
        }
        return { organizationName: row.organization_name };
      });
    },

    /** Public one-click unsubscribe from optional notification email. */
    stopEventInvitationEmail(token: string) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await repository.stopEventInvitationEmail(sql, token);
        if (result.rows[0]?.stopped !== true) {
          throw new ApiError(404, 'not_found', 'This link is not valid.');
        }
      });
    },

    unsubscribeNotificationEmail(token: string) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await repository.unsubscribeNotificationEmail(
          sql,
          token,
        );
        const row = result.rows[0];
        if (!row) {
          throw new ApiError(
            404,
            'not_found',
            'This unsubscribe link is not valid.',
          );
        }
        return {
          choice: row.choice as
            | 'alerts'
            | 'learning'
            | 'communications'
            | 'purchases'
            | 'schedule'
            | 'summary',
        };
      });
    },

    listCampaigns(
      credential: string,
      organizationId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql) => {
          const result = await repository.listCampaigns(
            sql,
            organizationId,
            fetchLimit,
            after,
          );
          const page = pageOf(result.rows, limit, (row) => row.id);
          return {
            items: page.items.map((row) => ({
              id: row.id,
              organizationId: row.owner_id,
              senderId: row.sender_id,
              title: row.title,
              state: row.state,
              scheduledAt: row.scheduled_at ? instant(row.scheduled_at) : null,
              createdAt: instant(row.created_at),
            })),
            nextCursor: page.nextCursor,
          };
        },
        organizationId,
      );
    },
    getCampaign(
      credential: string,
      organizationId: string,
      campaignId: string,
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql) => {
          const result = await repository.campaignDetail(
            sql,
            organizationId,
            campaignId,
          );
          const row = requireVisibleResult(result.rows);
          return {
            id: row.id,
            organizationId: row.owner_id,
            senderId: row.sender_id,
            title: row.title,
            state: row.state,
            scheduledAt: row.scheduled_at ? instant(row.scheduled_at) : null,
            createdAt: instant(row.created_at),
          };
        },
        organizationId,
      );
    },
    createCampaign(
      credential: string,
      organizationId: string,
      body: { id: string; senderId: string; title: string },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql) => {
          const result = await repository.createDraftCampaign(sql, {
            organizationId,
            campaignId: body.id,
            senderId: body.senderId,
            title: body.title,
          });
          const row = requireMutationRowReceipt(
            result.rows,
            body.id,
            (item) => item.campaign_id,
            new ApiError(
              503,
              'unavailable',
              'The campaign draft could not be verified.',
            ),
          );
          return {
            campaignId: row.campaign_id,
            state: row.campaign_state,
          };
        },
        organizationId,
      );
    },

    appendCampaignMessage(
      credential: string,
      organizationId: string,
      campaignId: string,
      body: { id: string; revision: number; subject: string; bodyText: string },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql) => {
          const result = await repository.appendCampaignMessage(sql, {
            organizationId,
            campaignId,
            ...body,
          });
          const row = requireMutationRowReceipt(
            result.rows,
            body.id,
            (item) => item.id,
            new ApiError(
              503,
              'unavailable',
              'The campaign message could not be verified.',
            ),
          );
          return campaignMessage(row);
        },
        organizationId,
      );
    },

    readCampaignMessage(
      credential: string,
      organizationId: string,
      campaignId: string,
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        true,
        async (sql) => {
          const result = await repository.readCampaignMessage(
            sql,
            organizationId,
            campaignId,
          );
          const row = requireVisibleResult(result.rows);
          return campaignMessage(row);
        },
        organizationId,
      );
    },

    scheduleCampaign(
      credential: string,
      organizationId: string,
      campaignId: string,
      body: { listId: string; scheduledAt: string },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql) => {
          const result = await repository.scheduleCampaignFromList(sql, {
            organizationId,
            campaignId,
            listId: body.listId,
            scheduledAt: body.scheduledAt,
          });
          const row = requireMutationRowReceipt(
            result.rows,
            campaignId,
            (item) => item.campaign_id,
            new ApiError(
              503,
              'unavailable',
              'The campaign schedule could not be verified.',
            ),
          );
          return {
            campaignId: row.campaign_id,
            state: row.campaign_state,
            recipientCount: row.recipient_count,
          };
        },
        organizationId,
      );
    },
    cancelCampaign(
      credential: string,
      organizationId: string,
      campaignId: string,
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql) => {
          const result = await repository.cancelCampaign(
            sql,
            organizationId,
            campaignId,
          );
          const row = requireMutationRowReceipt(
            result.rows,
            campaignId,
            (item) => item.campaign_id,
            new ApiError(
              503,
              'unavailable',
              'The campaign cancellation could not be verified.',
            ),
          );
          return { campaignId: row.campaign_id, state: row.campaign_state };
        },
        organizationId,
      );
    },

    prepareDelivery(
      credential: string,
      organizationId: string,
      campaignId: string,
      body: { recipientId: string; deliveryId: string },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql) => {
          const result = await repository.prepareCampaignDelivery(sql, {
            organizationId,
            campaignId,
            recipientId: body.recipientId,
            deliveryId: body.deliveryId,
          });
          const deliveryFailure = new ApiError(
            503,
            'unavailable',
            'The campaign delivery decision could not be verified.',
          );
          const row = requireMutationRowReceipt(
            result.rows,
            body.deliveryId,
            (item) => item.delivery_id,
            deliveryFailure,
          );
          if (!['queued', 'suppressed'].includes(row.delivery_state)) {
            throw deliveryFailure;
          }
          return {
            deliveryId: row.delivery_id,
            state: row.delivery_state,
            providerAccepted: false as const,
          };
        },
        organizationId,
      );
    },
  };
}

function campaignMessage(row: repository.CampaignMessageRow) {
  return {
    id: row.id,
    revision: row.revision,
    subject: row.subject,
    bodyText: row.body_text,
    publishedAt: instant(row.published_at),
  };
}
