import {
  type Principal,
  requireCommandAttribution,
  requireOperationWorkspace,
  withSessionPrincipal,
  withCommandAttributionBoundary,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import {
  ApiError,
  requireMatchingField,
  requireMutationReceipt,
  requireMutationResult,
  requireVisibleResult,
} from '../../foundation/errors.js';
import { pageOf, pageInput } from '../../foundation/http.js';
import { deterministicId } from '../../foundation/identity.js';

export interface ObservationInput {
  operationId: string;
  personId: string;
  contextKind: 'self' | 'guardian' | 'class' | 'session';
  contextId: string | null;
  observedAt: string;
  category: string;
  source: string;
  observation: string;
  actionTaken: string;
  idempotencyKey: string;
}

export interface TriageInput {
  operationId: string;
  reason: string;
  idempotencyKey: string;
}

export interface TransitionInput extends TriageInput {
  expectedState: string;
  nextState: string;
}

interface ReceiptRow {
  report_id: string;
  received_at: Date;
}

interface IntakeRow extends ReceiptRow {
  report: Record<string, unknown>;
}

interface IntakeQuery {
  operationId: string;
  limit?: number;
  cursor?: string;
}

/** A request can narrow, but never broaden, the resolved workspace. */
export function requireCareOperation(
  principal: Principal,
  operationId: string,
  selectedSiteId: string | undefined,
  contextKind?: ObservationInput['contextKind'],
): string | null {
  requireCommandAttribution(principal);
  // Personal participation is not an institutional staff workspace.
  // SQL independently verifies active enrollment and guardian authority.
  if (
    principal.workspace.state === 'none' &&
    !selectedSiteId &&
    (contextKind === 'self' || contextKind === 'guardian')
  ) {
    return null;
  }
  requireOperationWorkspace(principal, operationId);
  if (
    principal.workspace.state !== 'resolved' ||
    (principal.workspace.operationId &&
      principal.workspace.operationId !== operationId)
  ) {
    throw new ApiError(404, 'not_found', 'The resource was not found.');
  }
  if (selectedSiteId) {
    if (
      contextKind !== 'session' ||
      principal.workspace.siteId !== selectedSiteId
    ) {
      throw new ApiError(
        403,
        'context_required',
        'Choose the authorized operation or matching session site.',
      );
    }
    return selectedSiteId;
  }
  return null;
}

function receipt(row: ReceiptRow) {
  return {
    reportId: row.report_id,
    receivedAt: row.received_at.toISOString(),
    state: 'received' as const,
  };
}

function commandId(actor: string, kind: string, key: string): string {
  return deterministicId(['student-safeguarding', kind, actor, key]);
}

function page(rows: IntakeRow[], limit: number) {
  const result = pageOf(rows, limit, (row) => row.report_id);
  return {
    items: result.items.map((row) => ({
      ...receipt(row),
      report: row.report,
    })),
    nextCursor: result.nextCursor,
  };
}

/** Prepared canonical SIS service. Registration requires the accepted
 * safeguarding migration and operational response coverage.
 */
export function createSafeguardingIntakeService(database: Database) {
  return {
    submit(
      credential: string,
      body: ObservationInput,
      selectedSiteId?: string,
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          const site = requireCareOperation(
            principal,
            body.operationId,
            selectedSiteId,
            body.contextKind,
          );
          const contextual =
            body.contextKind === 'class' || body.contextKind === 'session';
          if (
            contextual !== Boolean(body.contextId) ||
            (body.contextKind === 'self' &&
              body.personId !== principal.actorPersonId)
          ) {
            throw new ApiError(
              422,
              'invalid_precondition',
              'The selected reporting subject or context is invalid.',
            );
          }
          const reportId = commandId(
            principal.actorPersonId,
            'report',
            body.idempotencyKey,
          );
          const result = await sql.query<{ id: string }>(
            `SELECT becomuna_auth.submit_safeguarding_observation(
              $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13
            ) AS id`,
            [
              principal.sessionId,
              principal.digest,
              reportId,
              body.operationId,
              body.personId,
              body.contextKind,
              body.contextId,
              site,
              body.observedAt,
              body.category,
              body.source,
              body.observation,
              body.actionTaken,
            ],
          );
          requireMutationReceipt(result.rows[0]?.id, reportId);
          const readback = await sql.query<ReceiptRow>(
            `SELECT * FROM becomuna_auth.my_safeguarding_receipt($1,$2,$3)`,
            [principal.sessionId, principal.digest, reportId],
          );
          return receipt(requireVisibleResult(readback.rows));
        },
      );
    },
    receipt(credential: string, reportId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          const result = await sql.query<ReceiptRow>(
            `SELECT * FROM becomuna_auth.my_safeguarding_receipt($1,$2,$3)`,
            [principal.sessionId, principal.digest, reportId],
          );
          return receipt(requireVisibleResult(result.rows));
        },
      );
    },
    queue(credential: string, query: IntakeQuery, selectedSiteId?: string) {
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireCareOperation(principal, query.operationId, selectedSiteId);
          const { limit, fetchLimit, after } = pageInput(query);
          const result = await sql.query<IntakeRow>(
            `SELECT * FROM becomuna_auth.safeguarding_intake_queue($1,$2,$3,$4,$5)`,
            [
              principal.sessionId,
              principal.digest,
              query.operationId,
              fetchLimit,
              after,
            ],
          );
          return page(result.rows, limit);
        },
      );
    },
    triage(
      credential: string,
      reportId: string,
      body: TriageInput,
      selectedSiteId?: string,
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCareOperation(principal, body.operationId, selectedSiteId);
          const actor = principal.actorPersonId;
          const key = body.idempotencyKey;
          const caseId = commandId(actor, 'case', key);
          const result = await sql.query<{ id: string }>(
            `SELECT becomuna_auth.triage_safeguarding_observation($1,$2,$3,$4,$5,$6,$7,$8) AS id`,
            [
              principal.sessionId,
              principal.digest,
              body.operationId,
              reportId,
              caseId,
              commandId(actor, 'case-access', key),
              commandId(actor, 'triage-event', key),
              body.reason,
            ],
          );
          requireMutationReceipt(result.rows[0]?.id, caseId);
          return { caseId, state: 'triaged' as const };
        },
      );
    },
    caseIntake(
      credential: string,
      caseId: string,
      query: IntakeQuery,
      selectedSiteId?: string,
    ) {
      return withSessionPrincipal(
        database,
        credential,
        true,
        async (sql, principal) => {
          requireCareOperation(principal, query.operationId, selectedSiteId);
          const { limit, fetchLimit, after } = pageInput(query);
          const result = await sql.query<IntakeRow>(
            `SELECT * FROM becomuna_auth.safeguarding_case_intake($1,$2,$3,$4,$5,$6)`,
            [
              principal.sessionId,
              principal.digest,
              query.operationId,
              caseId,
              fetchLimit,
              after,
            ],
          );
          return page(result.rows, limit);
        },
      );
    },
    transition(
      credential: string,
      caseId: string,
      body: TransitionInput,
      selectedSiteId?: string,
    ) {
      return withSessionPrincipal(
        database,
        credential,
        false,
        async (sql, principal) => {
          requireCareOperation(principal, body.operationId, selectedSiteId);
          const eventId = commandId(
            principal.actorPersonId,
            'case-transition',
            body.idempotencyKey,
          );
          const result = await sql.query<{ state: string }>(
            `SELECT becomuna_auth.advance_safeguarding_case($1,$2,$3,$4,$5,$6,$7,$8) AS state`,
            [
              principal.sessionId,
              principal.digest,
              body.operationId,
              caseId,
              eventId,
              body.expectedState,
              body.nextState,
              body.reason,
            ],
          );
          const row = requireMutationResult(result.rows);
          requireMatchingField(
            row.state,
            body.nextState,
            new ApiError(
              409,
              'conflict',
              'The safeguarding case state did not match.',
            ),
          );
          return { caseId, eventId, state: body.nextState };
        },
      );
    },
  };
}
