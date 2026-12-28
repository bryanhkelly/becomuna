import {
  withAttributedPrincipal as withActor,
  type Principal,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { requireMutationReceipt } from '../../foundation/errors.js';
import { instant, pageInput, pageOf } from '../../foundation/http.js';
import { deterministicId } from '../../foundation/identity.js';

export type AddCollector = {
  learnerId: string;
  self: boolean;
  givenName?: string;
  familyName?: string;
  relationship?: string;
  validTo?: string;
  idempotencyKey: string;
};
export const releaseBases = [
  'court_order',
  'guardian_agreement',
  'emergency_over',
  'recorded_in_error',
] as const;
export type RequestRelease = {
  operationId: string;
  basis: (typeof releaseBases)[number];
  evidence: string;
  idempotencyKey: string;
};
export type DecideRelease = {
  operationId: string;
  decision: 'approved' | 'declined';
  note: string;
};

type CollectorList = {
  mayAuthorize: boolean;
  onHold: boolean;
  items: {
    authorizationId: string;
    givenName: string;
    familyName: string;
    relationship: string | null;
    isSelf: boolean;
    validFrom: string;
    validTo: string | null;
  }[];
};
type PendingRelease = {
  releaseId: string;
  basis: RequestRelease['basis'];
  evidence: string;
  requestedByName: string;
  requestedAt: string;
  requestedByMe: boolean;
};

function commandId(principal: Principal, kind: string, ...keys: string[]) {
  return deterministicId([kind, principal.actorPersonId, ...keys]);
}

/** Who may collect a child, and lifting the custody hold that stops everyone.
 * The database decides who may do each; a second person approves a lift. */
export function createChildReleaseService(database: Database) {
  return {
    collectors(credential: string, learnerId: string) {
      return withActor(database, credential, true, async (sql, principal) => {
        const result = await sql.query<{ collectors: CollectorList }>(
          'SELECT becomuna_auth.my_pickup_collectors($1,$2,$3) AS collectors',
          [principal.sessionId, principal.digest, learnerId],
        );
        const { mayAuthorize, onHold, items } = result.rows[0]!.collectors;
        return {
          mayAuthorize,
          onHold,
          items: items.map((item) => ({
            ...item,
            validFrom: instant(new Date(item.validFrom)),
            validTo: item.validTo ? instant(new Date(item.validTo)) : null,
          })),
        };
      });
    },
    addCollector(credential: string, body: AddCollector) {
      return withActor(database, credential, false, async (sql, principal) => {
        const id = (kind: string) =>
          commandId(principal, kind, body.learnerId, body.idempotencyKey);
        const authorizationId = id('pickup-authorization');
        const result = await sql.query<{ id: string }>(
          `SELECT becomuna_auth.authorize_pickup_collector(
             $1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS id`,
          [
            principal.sessionId,
            principal.digest,
            authorizationId,
            id('pickup-collector'),
            body.learnerId,
            body.self,
            body.givenName ?? null,
            body.familyName ?? null,
            body.relationship ?? null,
            body.validTo ?? null,
          ],
        );
        requireMutationReceipt(result.rows[0]?.id, authorizationId);
        return { authorizationId };
      });
    },
    stopCollector(credential: string, authorizationId: string) {
      return withActor(database, credential, false, async (sql, principal) => {
        const result = await sql.query<{ revoked_at: Date }>(
          'SELECT becomuna_auth.revoke_pickup_collector($1,$2,$3) AS revoked_at',
          [principal.sessionId, principal.digest, authorizationId],
        );
        return {
          authorizationId,
          revokedAt: instant(result.rows[0]!.revoked_at),
        };
      });
    },
    holds(
      credential: string,
      query: { operationId: string; limit?: number; cursor?: string },
    ) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, fetchLimit, after } = pageInput(query);
        const result = await sql.query<{
          hold_id: string;
          person_id: string;
          given_name: string;
          family_name: string;
          reason: string;
          recorded_by_name: string;
          valid_from: Date;
          valid_to: Date | null;
          release: PendingRelease | null;
        }>('SELECT * FROM becomuna_auth.list_custody_holds($1,$2,$3,$4,$5)', [
          principal.sessionId,
          principal.digest,
          query.operationId,
          fetchLimit,
          after,
        ]);
        return pageOf(
          result.rows.map((row) => ({
            custodyHoldId: row.hold_id,
            personId: row.person_id,
            givenName: row.given_name,
            familyName: row.family_name,
            reason: row.reason,
            recordedByName: row.recorded_by_name,
            validFrom: instant(row.valid_from),
            validTo: row.valid_to ? instant(row.valid_to) : null,
            release: row.release && {
              ...row.release,
              requestedAt: instant(new Date(row.release.requestedAt)),
            },
          })),
          limit,
          (row) => row.custodyHoldId,
        );
      });
    },
    requestRelease(credential: string, holdId: string, body: RequestRelease) {
      return withActor(database, credential, false, async (sql, principal) => {
        const releaseId = commandId(
          principal,
          'custody-hold-release',
          holdId,
          body.idempotencyKey,
        );
        const result = await sql.query<{ id: string }>(
          `SELECT becomuna_auth.request_custody_hold_release(
             $1,$2,$3,$4,$5,$6,$7) AS id`,
          [
            principal.sessionId,
            principal.digest,
            body.operationId,
            holdId,
            releaseId,
            body.basis,
            body.evidence,
          ],
        );
        requireMutationReceipt(result.rows[0]?.id, releaseId);
        return { releaseId, state: 'requested' as const };
      });
    },
    decideRelease(
      credential: string,
      holdId: string,
      releaseId: string,
      body: DecideRelease,
    ) {
      return withActor(database, credential, false, async (sql, principal) => {
        const result = await sql.query<{ state: DecideRelease['decision'] }>(
          `SELECT becomuna_auth.decide_custody_hold_release(
             $1,$2,$3,$4,$5,$6,$7) AS state`,
          [
            principal.sessionId,
            principal.digest,
            body.operationId,
            holdId,
            releaseId,
            body.decision === 'approved',
            body.note,
          ],
        );
        return { releaseId, state: result.rows[0]!.state };
      });
    },
  };
}
