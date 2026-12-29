import {
  withOrganizationCommand,
  withSessionSql,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import {
  ApiError,
  requireSingleMutationRow,
  requireVerifiedValue,
  requireVisibleResult,
} from '../../foundation/errors.js';
import { pageInputAfter, pageOfUuid } from '../../foundation/http.js';
import * as repository from './repository.js';
import type { CaptureInput, CoverageInput } from './repository.js';

const reportingCommandFailure = new ApiError(
  503,
  'unavailable',
  'The reporting command could not be verified.',
);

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
    participationByLocation(
      credential: string,
      organizationId: string,
      start: string,
      end: string,
    ) {
      // Site leaders work in one site, so the database decides which locations.
      return withSessionSql(
        database,
        credential,
        true,
        async (sql) => {
          const result = await repository.participationByLocation(
            sql,
            organizationId,
            start,
            end,
          );
          return {
            periodStart: start,
            periodEndExclusive: end,
            items: result.rows.map((row) => ({
              siteId: row.site_id,
              siteName: row.site_name,
              joined: Number(row.joined),
              completed: Number(row.completed),
              waiting: Number(row.waiting),
              home: Number(row.home),
            })),
          };
        },
        organizationId,
      );
    },
    executiveScorecard(
      credential: string,
      organizationId: string,
      start: string,
      end: string,
      currency: string,
    ) {
      return withOrganizationCommand(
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
      return withOrganizationCommand(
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
          const row = requireVisibleResult(result.rows);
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
      return withOrganizationCommand(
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
      return withOrganizationCommand(
        database,
        credential,
        organizationId,
        true,
        async (sql, actor) => {
          const {
            limit: bounded,
            fetchLimit,
            after: afterId,
          } = pageInputAfter({ after, limit });
          const result = await repository.grantOptions(
            sql,
            actor,
            metricVersionId,
            afterId,
            fetchLimit,
          );
          const page = pageOfUuid(result.rows, bounded, (row) => row.grant_id);
          return {
            items: page.items.map((row) => ({
              grantId: row.grant_id,
              scopeId: row.scope_id,
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    capture(credential: string, organizationId: string, input: CaptureInput) {
      return withOrganizationCommand(
        database,
        credential,
        organizationId,
        false,
        async (sql, actor) => {
          const result = await repository.capture(sql, actor, input);
          return {
            observationId: requireVerifiedValue(
              result.rows[0]?.id,
              reportingCommandFailure,
            ),
          };
        },
      );
    },
    proposeCoverage(
      credential: string,
      organizationId: string,
      input: CoverageInput,
    ) {
      return withOrganizationCommand(
        database,
        credential,
        organizationId,
        false,
        async (sql, actor) => {
          const result = await repository.proposeCoverage(sql, actor, input);
          return {
            proposalId: requireVerifiedValue(
              result.rows[0]?.id,
              reportingCommandFailure,
            ),
          };
        },
      );
    },
    decideCoverage(
      credential: string,
      organizationId: string,
      id: string,
      decision: 'approved' | 'rejected',
    ) {
      return withOrganizationCommand(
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
          const coverageFailure = new ApiError(
            503,
            'unavailable',
            'The coverage decision could not be verified.',
          );
          const row = requireSingleMutationRow(result.rows, coverageFailure);
          if (decision === 'rejected' && row.id !== null) {
            throw coverageFailure;
          }
          return {
            proposalId: id,
            decision,
            attestationId:
              decision === 'approved'
                ? requireVerifiedValue(row.id, coverageFailure)
                : null,
          };
        },
      );
    },
    prepareReview(
      credential: string,
      organizationId: string,
      observationId: string,
    ) {
      return withOrganizationCommand(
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
          return {
            reviewId: requireVerifiedValue(
              result.rows[0]?.id,
              reportingCommandFailure,
            ),
          };
        },
      );
    },
    decideReview(
      credential: string,
      organizationId: string,
      id: string,
      decision: 'approved' | 'rejected',
    ) {
      return withOrganizationCommand(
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
      return withOrganizationCommand(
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
      return withOrganizationCommand(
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
