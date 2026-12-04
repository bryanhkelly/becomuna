import type { Database } from '../../foundation/database.js';
import {
  requireCommandAttribution,
  withPrincipal,
} from '../../foundation/context.js';
import { ApiError } from '../../foundation/errors.js';
import * as repository from './repository.js';

function one<T>(rows: T[]): T {
  const row = rows[0];
  if (!row) {
    throw new ApiError(500, 'internal_error', 'An unexpected error occurred.');
  }
  return row;
}

function assertScope(organizationId: string, selected: string | undefined) {
  if (selected && selected !== organizationId) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
}

export function createCampaignService(database: Database) {
  return {
    create(
      credential: string,
      organizationId: string,
      selected: string | undefined,
      body: { id: string; senderId: string; title: string },
    ) {
      assertScope(organizationId, selected);
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const result = await repository.createCampaign(
            sql,
            {
              sessionId: principal.sessionId,
              digest: principal.digest,
              organizationId,
            },
            body,
          );
          return { id: one(result.rows).id };
        },
      );
    },
    schedule(
      credential: string,
      organizationId: string,
      selected: string | undefined,
      campaignId: string,
      body: { listId: string; scheduledAt: string },
    ) {
      assertScope(organizationId, selected);
      const timestamp = new Date(body.scheduledAt);
      if (!Number.isFinite(timestamp.getTime())) {
        throw new ApiError(
          400,
          'invalid_request',
          'Invalid scheduled instant.',
        );
      }
      const scheduledAt = timestamp.toISOString();
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const result = await repository.scheduleCampaign(
            sql,
            {
              sessionId: principal.sessionId,
              digest: principal.digest,
              organizationId,
            },
            campaignId,
            { listId: body.listId, scheduledAt },
          );
          return {
            id: campaignId,
            state: 'scheduled' as const,
            scheduledAt,
            recipientCount: one(result.rows).recipient_count,
          };
        },
      );
    },
    cancel(
      credential: string,
      organizationId: string,
      selected: string | undefined,
      campaignId: string,
    ) {
      assertScope(organizationId, selected);
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          const result = await repository.cancelCampaign(
            sql,
            {
              sessionId: principal.sessionId,
              digest: principal.digest,
              organizationId,
            },
            campaignId,
          );
          return { id: one(result.rows).id, state: 'cancelled' as const };
        },
      );
    },
  };
}
