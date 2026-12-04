import type { Database } from '../../foundation/database.js';
import { ApiError } from '../../foundation/errors.js';
import {
  requireCommandAttribution,
  requireWorkspaceSelection,
  withPrincipal,
} from '../../foundation/context.js';
import { deterministicId } from '../../foundation/identity.js';
import {
  decodeCursor,
  instant,
  limitOf,
  pageOf,
} from '../../foundation/http.js';
import * as repository from './repository.js';

/**
 * Conference booking notifications use booking+recipient identity to deduplicate.
 * The database must validate the booking and recipient independently. No external
 * delivery/acceptance is claimed by materializing a feed notification.
 */
export function createCommunicationsService(database: Database) {
  return {
    list(credential: string, query: { limit?: number; cursor?: string }) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(database, credential, true, async (sql) => {
        const result = await repository.listNotifications(
          sql,
          limit + 1,
          after,
        );
        const page = pageOf(result.rows, limit, (row) => row.id);
        return {
          items: page.items.map((row) => ({
            id: row.id,
            kind: row.kind,
            state: row.state,
            payload: row.payload,
            createdAt: instant(row.created_at),
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    enqueueBooking(credential: string, bookingId: string) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          // The scoped DB command must independently verify the current booked
          // state and booking authority; actorPersonId is from the signed session.
          const notificationId = deterministicId([
            'ws07-conference-booking-notification-v1',
            bookingId,
            principal.actorPersonId,
          ]);
          const result = await repository.enqueueConferenceBooking(sql, {
            bookingId,
            notificationId,
          });
          const persisted = result.rows[0];
          if (!persisted || persisted.id !== notificationId) {
            throw new ApiError(
              503,
              'unavailable',
              'The notification intent could not be verified.',
            );
          }
          return { notificationId: persisted.id, state: persisted.state };
        },
      );
    },
    markRead(credential: string, notificationId: string) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const result = await repository.markRead(sql, notificationId);
          if (result.rows[0]?.id !== notificationId) {
            throw new ApiError(
              503,
              'unavailable',
              'The notification state could not be verified.',
            );
          }
          return { notificationId, state: 'read' as const };
        },
      );
    },

    listCampaigns(
      credential: string,
      organizationId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const limit = limitOf(query.limit);
      const after = query.cursor ? decodeCursor(query.cursor) : null;
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireWorkspaceSelection(principal);
          const result = await repository.listCampaigns(
            sql,
            organizationId,
            limit + 1,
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
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireWorkspaceSelection(principal);
          const result = await repository.campaignDetail(
            sql,
            organizationId,
            campaignId,
          );
          const row = result.rows[0];
          if (!row) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireWorkspaceSelection(principal);
          const result = await repository.createDraftCampaign(sql, {
            organizationId,
            campaignId: body.id,
            senderId: body.senderId,
            title: body.title,
          });
          const row = result.rows[0];
          if (!row || row.campaign_id !== body.id) {
            throw new ApiError(
              503,
              'unavailable',
              'The campaign draft could not be verified.',
            );
          }
          return {
            campaignId: row.campaign_id,
            state: row.campaign_state,
          };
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireWorkspaceSelection(principal);
          const result = await repository.scheduleCampaignFromList(sql, {
            organizationId,
            campaignId,
            listId: body.listId,
            scheduledAt: body.scheduledAt,
          });
          const row = result.rows[0];
          if (!row || row.campaign_id !== campaignId) {
            throw new ApiError(
              503,
              'unavailable',
              'The campaign schedule could not be verified.',
            );
          }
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
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireWorkspaceSelection(principal);
          const result = await repository.cancelCampaign(
            sql,
            organizationId,
            campaignId,
          );
          const row = result.rows[0];
          if (!row || row.campaign_id !== campaignId) {
            throw new ApiError(
              503,
              'unavailable',
              'The campaign cancellation could not be verified.',
            );
          }
          return { campaignId: row.campaign_id, state: row.campaign_state };
        },
        organizationId,
      );
    },

    invalidateCancelledBooking(credential: string, bookingId: string) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const notificationId = deterministicId([
            'ws07-conference-booking-notification-v1',
            bookingId,
            principal.actorPersonId,
          ]);
          const result =
            await repository.invalidateCancelledBookingNotification(sql, {
              bookingId,
              notificationId,
            });
          const row = result.rows[0];
          if (!row || row.id !== notificationId || row.state !== 'archived') {
            throw new ApiError(
              503,
              'unavailable',
              'The notification cancellation could not be verified.',
            );
          }
          return { notificationId: row.id, state: row.state };
        },
      );
    },

    prepareDelivery(
      credential: string,
      organizationId: string,
      campaignId: string,
      body: { recipientId: string; deliveryId: string },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireWorkspaceSelection(principal);
          const result = await repository.prepareCampaignDelivery(sql, {
            organizationId,
            campaignId,
            recipientId: body.recipientId,
            deliveryId: body.deliveryId,
          });
          const row = result.rows[0];
          if (
            !row ||
            row.delivery_id !== body.deliveryId ||
            !['queued', 'suppressed'].includes(row.delivery_state)
          ) {
            throw new ApiError(
              503,
              'unavailable',
              'The campaign delivery decision could not be verified.',
            );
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
