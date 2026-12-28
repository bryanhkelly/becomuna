import type { Database, Sql } from '../../foundation/database.js';
import {
  withAttributedPrincipal,
  withCommandAttributionBoundary,
} from '../../foundation/context.js';
import { ApiError, requireVisibleResult } from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import {
  projectionPage,
  type ProjectionPageQuery,
} from '../../foundation/projection-page.js';
import type { LaunchScope } from './contracts.js';
import { requireLaunchScope } from './service.js';

export type SiteLaunchApprovalState =
  | 'not_requested'
  | 'pending'
  | 'approved'
  | 'declined'
  | 'expired'
  | 'withdrawn';

export type SiteLaunchApproval = {
  siteId: string;
  siteName: string;
  siteKind: string;
  timezone: string;
  organizationId: string;
  organizationName: string;
  operationId: string | null;
  state: SiteLaunchApprovalState;
  applicationId: string | null;
  requestedAt: string | null;
  requestedBy: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  note: string | null;
  inForce: boolean;
  endsSoon: boolean;
  authorization: {
    id: string;
    state: string;
    issuer: string;
    validFrom: string;
    validTo: string | null;
  } | null;
};

export type SiteLaunchApprovalFilter =
  'pending' | 'approved' | 'declined' | 'all';

type Register = {
  types: { key: string; label: string }[];
  documents: {
    id: string;
    documentType: string;
    title: string;
    expiresOn: string | null;
    status: 'valid' | 'expiring' | 'expired';
    file: object | null;
  }[];
  missing: string[];
};

function approval(value: unknown): SiteLaunchApproval {
  if (!value || typeof value !== 'object') {
    throw new ApiError(404, 'not_found', 'Site not found.');
  }
  return value as SiteLaunchApproval;
}

async function single(sql: Sql, text: string, values: unknown[]) {
  const result = await sql.query<{ approval: unknown }>(text, values);
  return approval(result.rows[0]?.approval);
}

export function createSiteLaunchApprovalService(database: Database) {
  return {
    /** The launch approval of one site, for its organization's managers,
     * a manager of that site, and launch approvers. Site leaders read it
     * in the selected workspace; approvers may read any site. */
    get(credential: string, scope: LaunchScope) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        (sql, principal) => {
          if (
            !principal.workspace.capabilities.includes('approve_site_launch')
          ) {
            requireLaunchScope(principal, scope);
          }
          return single(
            sql,
            'SELECT becomuna_auth.get_site_launch_approval($1,$2) AS approval',
            [scope.organizationId, scope.siteId],
          );
        },
      );
    },

    /** A manager of the site's organization asks for launch approval. */
    request(
      credential: string,
      scope: LaunchScope,
      body: { idempotencyKey: string },
    ) {
      return withAttributedPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireLaunchScope(principal, scope);
          return single(
            sql,
            'SELECT becomuna_auth.request_site_launch_approval($1,$2,$3,$4,$5,$6) AS approval',
            [
              principal.sessionId,
              principal.digest,
              scope.organizationId,
              scope.operationId,
              scope.siteId,
              deterministicId([
                'site-launch-approval-request',
                principal.actorPersonId,
                scope.siteId,
                body.idempotencyKey,
              ]),
            ],
          );
        },
      );
    },

    /** The approval queue, for launch approvers. */
    list(
      credential: string,
      state: SiteLaunchApprovalFilter,
      query: ProjectionPageQuery = {},
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        (sql, principal) =>
          projectionPage<
            { item: SiteLaunchApproval; cursor_at?: string | null },
            SiteLaunchApproval
          >(
            sql,
            query,
            `launch-approvals:${principal.actorPersonId}:${state}`,
            ['time', 'id'],
            'becomuna_auth.list_site_launch_approvals_page(text,integer,timestamptz,uuid)',
            async (limit, after) =>
              (
                await sql.query<{
                  item: SiteLaunchApproval;
                  cursor_at: string | null;
                }>(
                  `SELECT f.item, to_char((f.item->>'requestedAt')::timestamptz AT TIME ZONE 'UTC',
                    'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at
                   FROM jsonb_array_elements(becomuna_auth.list_site_launch_approvals_page($1,$2,$3,$4))
                      WITH ORDINALITY AS f(item, position)
                   ORDER BY f.position`,
                  [state, limit, ...after],
                )
              ).rows,
            async () => {
              const result = await sql.query<{ items: unknown }>(
                'SELECT becomuna_auth.list_site_launch_approvals($1,$2) AS items',
                [state, 200],
              );
              const items = Array.isArray(result.rows[0]?.items)
                ? (result.rows[0].items as SiteLaunchApproval[])
                : [];
              return items.map((item) => ({ item }));
            },
            (row) => [row.cursor_at ?? null, row.item.siteId],
            (row) => row.item,
            50,
          ),
      );
    },

    /** A launch approver approves or declines a pending request. */
    decide(
      credential: string,
      applicationId: string,
      body: {
        decision: 'approved' | 'denied';
        note: string | null;
        validUntil?: string | null;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        (sql, principal) =>
          single(
            sql,
            'SELECT becomuna_auth.decide_site_launch_approval($1,$2,$3,$4,$5,$6,$7) AS approval',
            [
              principal.sessionId,
              principal.digest,
              applicationId,
              body.decision,
              body.note,
              deterministicId([
                'site-launch-approval-decision',
                principal.actorPersonId,
                applicationId,
                body.idempotencyKey,
              ]),
              body.validUntil ?? null,
            ],
          ),
      );
    },

    /** A launch approver ends an approval that is in force. */
    withdraw(
      credential: string,
      applicationId: string,
      body: { reason: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        (sql, principal) =>
          single(
            sql,
            'SELECT becomuna_auth.withdraw_site_launch_approval($1,$2,$3,$4,$5) AS approval',
            [
              principal.sessionId,
              principal.digest,
              applicationId,
              body.reason,
              deterministicId([
                'site-launch-approval-withdrawal',
                principal.actorPersonId,
                applicationId,
                body.idempotencyKey,
              ]),
            ],
          ),
      );
    },

    /** The site's documents, for the person who decides its request. */
    documents(credential: string, applicationId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql) => {
          const result = await sql.query<{ register: Register }>(
            'SELECT becomuna_auth.list_launch_approval_documents($1) AS register',
            [applicationId],
          );
          const { register } = requireVisibleResult(result.rows);
          const label = (key: string) =>
            register.types.find((type) => type.key === key)?.label ?? key;
          return {
            documents: register.documents.map((document) => ({
              id: document.id,
              title: document.title,
              typeLabel: label(document.documentType),
              expiresOn: document.expiresOn,
              status: document.status,
              hasFile: Boolean(document.file),
            })),
            missing: register.missing.map(label),
          };
        },
      );
    },
  };
}
