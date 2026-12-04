import {
  requireOperationWorkspace,
  requireWorkspaceSelection,
  withPrincipal,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { instant } from '../../foundation/http.js';
import * as repository from './repository.js';

export function createWorkspaceService(database: Database) {
  return {
    workspace(credential: string, operationId?: string) {
      return withPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          if (operationId) {
            requireOperationWorkspace(principal, operationId);
          } else {
            requireWorkspaceSelection(principal);
          }
          const rows = await repository.workspaceItems(
            sql,
            operationId ?? null,
          );
          const sections = new Map<
            string,
            Array<{
              id: string;
              title: string;
              state: string;
              effectiveAt: string | null;
              details: Record<string, unknown>;
            }>
          >();
          for (const row of rows.rows) {
            const section = sections.get(row.section) ?? [];
            section.push({
              id: row.item_id,
              title: row.title,
              state: row.state,
              effectiveAt: instant(row.effective_at),
              details: row.details,
            });
            sections.set(row.section, section);
          }
          return {
            actorPersonId: principal.actorPersonId,
            organizationId: principal.workspace.organizationId,
            operationId:
              operationId ?? principal.workspace.operationId ?? undefined,
            roles: principal.workspace.roles,
            capabilities: principal.workspace.capabilities,
            sections: Object.fromEntries(sections),
          };
        },
      );
    },
    highlights(credential: string) {
      return withPrincipal(database, credential, true, async (sql) => {
        const rows = await repository.dashboardHighlights(sql);
        return {
          items: rows.rows.map((row) => ({
            id: row.highlight_id,
            title: row.title,
            link: row.link,
            mediaRef: row.media_ref,
            position: row.position,
            effectiveFrom: instant(row.effective_from),
            effectiveTo: instant(row.effective_to),
          })),
        };
      });
    },
  };
}
