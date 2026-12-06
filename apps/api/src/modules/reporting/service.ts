import {
  requireCommandAttribution,
  requireOrganizationLevelSelection,
  withPrincipal,
} from '../../foundation/context.js';
import type { Database, Sql } from '../../foundation/database.js';
import { ApiError } from '../../foundation/errors.js';
import * as repository from './repository.js';
import type {
  CaptureInput,
  CoverageInput,
  ReportingActor,
} from './repository.js';

function execute<T>(
  database: Database,
  credential: string,
  organizationId: string,
  readOnly: boolean,
  work: (sql: Sql, actor: ReportingActor) => Promise<T>,
): Promise<T> {
  return withPrincipal(
    database,
    credential,
    readOnly,
    (sql, principal) => {
      requireCommandAttribution(principal);
      requireOrganizationLevelSelection(principal, organizationId);
      return work(sql, {
        sessionId: principal.sessionId,
        digest: principal.digest,
        organizationId,
      });
    },
    organizationId,
  );
}

function requireId(value: string | null | undefined): string {
  if (!value) {
    throw new ApiError(
      503,
      'unavailable',
      'The reporting command could not be verified.',
    );
  }
  return value;
}

const reviewStates = [
  'ineligible',
  'revoked',
  'superseded',
  'awaiting_review',
  'rejected',
  'stale',
  'suppressed',
  'coverage_required',
  'approved_internal_only',
] as const;
export type { CaptureInput, CoverageInput };

export type ReviewState = (typeof reviewStates)[number];

function isReviewState(value: unknown): value is ReviewState {
  return reviewStates.some((state) => state === value);
}

export function createReportingService(database: Database) {
  return {
    executiveScorecard(
      credential: string,
      organizationId: string,
      start: string,
      end: string,
      currency: string,
    ) {
      return execute(
        database,
        credential,
        organizationId,
        true,
        async (sql, actor) => {
          const result = await repository.executiveScorecard(
            sql,
            actor,
            start,
            end,
            currency,
          );
          return {
            periodStart: start,
            periodEndExclusive: end,
            currency,
            items: result.rows.map((row) => {
              if (
                row.value_text !== null &&
                row.state !== 'approved_internal_only'
              ) {
                throw new ApiError(
                  503,
                  'unavailable',
                  'The scorecard disclosure could not be verified.',
                );
              }
              return {
                metricCode: row.metric_code,
                metricVersionId: row.metric_version_id,
                unit: row.unit,
                population: row.population,
                observationId: row.observation_id,
                value: row.value_text,
                state: row.state,
                capturedAt: row.captured_at?.toISOString() ?? null,
              };
            }),
          };
        },
      );
    },
    observationStatus(
      credential: string,
      organizationId: string,
      observationId: string,
    ) {
      return execute(
        database,
        credential,
        organizationId,
        true,
        async (sql, actor) => {
          const result = await repository.observationStatus(
            sql,
            actor,
            observationId,
          );
          const row = result.rows[0];
          if (!row) {
            throw new ApiError(404, 'not_found', 'The resource was not found.');
          }
          if (
            row.disclosure_state !== 'withheld' ||
            (row.review_state !== 'not_prepared' &&
              !isReviewState(row.review_state))
          ) {
            throw new ApiError(
              503,
              'unavailable',
              'The reporting observation could not be verified.',
            );
          }
          return {
            observationId: row.observation_id,
            metricVersionId: row.metric_version_id,
            scopeId: row.scope_id,
            periodStart: row.period_start,
            periodEndExclusive: row.period_end_exclusive,
            capturedAt: row.captured_at.toISOString(),
            reviewId: row.review_id,
            reviewState: row.review_state,
            disclosureState: 'withheld' as const,
          };
        },
      );
    },
    metricCatalog(credential: string, organizationId: string) {
      return execute(
        database,
        credential,
        organizationId,
        true,
        async (sql, actor) => {
          const result = await repository.metricCatalog(sql, actor);
          return {
            items: result.rows.map((row) => ({
              metricVersionId: row.metric_version_id,
              metricCode: row.metric_code,
              revision: row.revision,
              domain: row.domain,
              unit: row.unit,
              grain: row.grain,
              aggregation: row.aggregation,
              population: row.population,
              timeBasis: row.time_basis,
              historyKind: row.history_kind,
            })),
          };
        },
      );
    },
    grantOptions(
      credential: string,
      organizationId: string,
      metricVersionId: string,
      after: string | null,
      limit: number,
    ) {
      return execute(
        database,
        credential,
        organizationId,
        true,
        async (sql, actor) => {
          // The database caps reads at 100; request one additional row for exact pagination.
          const bounded = Math.max(1, Math.min(99, limit));
          const result = await repository.grantOptions(
            sql,
            actor,
            metricVersionId,
            after,
            bounded + 1,
          );
          const items = result.rows.slice(0, bounded).map((row) => ({
            grantId: row.grant_id,
            scopeId: row.scope_id,
          }));
          return {
            items,
            nextCursor:
              result.rows.length > bounded
                ? (items.at(-1)?.grantId ?? null)
                : null,
          };
        },
      );
    },
    capture(credential: string, organizationId: string, input: CaptureInput) {
      return execute(
        database,
        credential,
        organizationId,
        false,
        async (sql, actor) => {
          const result = await repository.capture(sql, actor, input);
          return { observationId: requireId(result.rows[0]?.id) };
        },
      );
    },
    proposeCoverage(
      credential: string,
      organizationId: string,
      input: CoverageInput,
    ) {
      return execute(
        database,
        credential,
        organizationId,
        false,
        async (sql, actor) => {
          const result = await repository.proposeCoverage(sql, actor, input);
          return { proposalId: requireId(result.rows[0]?.id) };
        },
      );
    },
    decideCoverage(
      credential: string,
      organizationId: string,
      id: string,
      decision: 'approved' | 'rejected',
    ) {
      return execute(
        database,
        credential,
        organizationId,
        false,
        async (sql, actor) => {
          const result = await repository.decideCoverage(
            sql,
            actor,
            id,
            decision,
          );
          if (
            result.rows.length !== 1 ||
            (decision === 'rejected' && result.rows[0]?.id !== null)
          ) {
            throw new ApiError(
              503,
              'unavailable',
              'The coverage decision could not be verified.',
            );
          }
          return {
            proposalId: id,
            decision,
            attestationId:
              decision === 'approved' ? requireId(result.rows[0]?.id) : null,
          };
        },
      );
    },
    prepareReview(
      credential: string,
      organizationId: string,
      observationId: string,
    ) {
      return execute(
        database,
        credential,
        organizationId,
        false,
        async (sql, actor) => {
          const result = await repository.prepareReview(
            sql,
            actor,
            observationId,
          );
          return { reviewId: requireId(result.rows[0]?.id) };
        },
      );
    },
    decideReview(
      credential: string,
      organizationId: string,
      id: string,
      decision: 'approved' | 'rejected',
    ) {
      return execute(
        database,
        credential,
        organizationId,
        false,
        async (sql, actor) => {
          await repository.decideReview(sql, actor, id, decision);
          return { reviewId: id, decision };
        },
      );
    },
    revokeReview(credential: string, organizationId: string, id: string) {
      return execute(
        database,
        credential,
        organizationId,
        false,
        async (sql, actor) => {
          await repository.revokeReview(sql, actor, id);
          return { reviewId: id, state: 'revoked' as const };
        },
      );
    },
    reviewStatus(credential: string, organizationId: string, id: string) {
      return execute(
        database,
        credential,
        organizationId,
        true,
        async (sql, actor) => {
          const result = await repository.reviewStatus(sql, actor, id);
          const state = result.rows[0]?.state;
          if (!isReviewState(state)) {
            throw new ApiError(
              503,
              'unavailable',
              'The reporting review status could not be verified.',
            );
          }
          return { reviewId: id, state };
        },
      );
    },
  };
}
