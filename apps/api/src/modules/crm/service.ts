import {
  requireCommandAttribution,
  requireWorkspaceSelection,
  withPrincipal,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { ApiError } from '../../foundation/errors.js';
import {
  decodeCursor,
  instant,
  limitOf,
  pageOf,
} from '../../foundation/http.js';
import * as repository from './repository.js';

export function createCrmService(database: Database) {
  return {
    createProspect(
      credential: string,
      organizationId: string,
      body: {
        id: string;
        personId: string;
        contactKind: 'email';
        contactValue: string;
      },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireWorkspaceSelection(principal);
          const result = await repository.createConsentedProspect(sql, {
            organizationId,
            prospectId: body.id,
            ...body,
          });
          const row = result.rows[0];
          if (row?.prospect_id !== body.id) {
            throw new ApiError(
              503,
              'unavailable',
              'The CRM prospect could not be verified.',
            );
          }
          return { prospectId: row.prospect_id, status: row.prospect_status };
        },
        organizationId,
      );
    },
    listProspects(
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
          const result = await repository.listProspects(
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
              personId: row.person_id,
              contactKind: row.contact_kind,
              contactValue: row.contact_value,
              status: row.status,
              createdAt: instant(row.created_at),
            })),
            nextCursor: page.nextCursor,
          };
        },
        organizationId,
      );
    },
    createList(
      credential: string,
      organizationId: string,
      body: { id: string; name: string },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireWorkspaceSelection(principal);
          const result = await repository.createRecruitmentList(
            sql,
            organizationId,
            body.id,
            body.name,
          );
          const row = result.rows[0];
          if (row?.list_id !== body.id) {
            throw new ApiError(
              503,
              'unavailable',
              'The CRM list could not be verified.',
            );
          }
          return { listId: row.list_id, name: row.list_name };
        },
        organizationId,
      );
    },
    addListMember(
      credential: string,
      organizationId: string,
      listId: string,
      body: { id: string; prospectId: string },
    ) {
      return withPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCommandAttribution(principal);
          requireWorkspaceSelection(principal);
          const result = await repository.addRecruitmentListMember(sql, {
            organizationId,
            listId,
            prospectId: body.prospectId,
            membershipId: body.id,
          });
          const row = result.rows[0];
          if (row?.membership_id !== body.id) {
            throw new ApiError(
              503,
              'unavailable',
              'The CRM list membership could not be verified.',
            );
          }
          return {
            membershipId: row.membership_id,
            state: row.membership_state,
          };
        },
        organizationId,
      );
    },
  };
}
