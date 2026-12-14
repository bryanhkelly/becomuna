import type { Database, Sql } from '../../foundation/database.js';
import {
  requireCommandAttribution,
  requireOrganizationLevelSelection,
  withPrincipal,
  type Principal,
} from '../../foundation/context.js';
import { requireMutationResult } from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import {
  instant,
  numericText,
  pageInput,
  pageOf,
} from '../../foundation/http.js';
import * as repository from './curriculum-repository.js';

type PageQuery = { limit?: number; cursor?: string };
type MarketplaceQuery = PageQuery & { search?: string };

export interface GrantCurriculumDistributionRightBody {
  distributorId: string;
  assetId: string;
  validTo: string | null;
  idempotencyKey: string;
}

export interface ProposeCurriculumDistributionBody {
  distributorId: string;
  courseVersionId: string;
  offeringVersionId: string;
  priceId: string;
  mandateValidTo: string | null;
  licenseValidTo: string | null;
  revenueShareAgreementId: string | null;
  idempotencyKey: string;
}

export interface SubmitCurriculumPurchaseBody {
  agreementId: string;
  priceId: string;
  idempotencyKey: string;
}

export interface FulfillCurriculumPurchaseBody {
  lineId: string;
  idempotencyKey: string;
}

function projectMarketplace(row: repository.MarketplaceRow) {
  return {
    listingId: row.listing_id,
    courseId: row.course_id,
    courseVersionId: row.course_version_id,
    title: row.title,
    revision: row.revision,
    supplierId: row.supplier_id,
    supplierName: row.supplier_name,
    distributorId: row.distributor_id,
    distributorName: row.distributor_name,
    priceId: row.price_id,
    currency: row.currency,
    unitAmount: numericText(row.unit_amount),
    licenseValidTo: instant(row.license_valid_to),
  };
}

function projectAcquired(row: repository.AcquiredRow) {
  return {
    licenseId: row.license_id,
    courseId: row.course_id,
    courseVersionId: row.course_version_id,
    title: row.title,
    revision: row.revision,
    supplierId: row.supplier_id,
    supplierName: row.supplier_name,
    orderId: row.order_id,
    listingId: row.listing_id,
    licenseStatus: row.license_status,
    fulfillmentState: row.fulfillment_state,
    validFrom: instant(row.valid_from),
    validTo: instant(row.valid_to),
    licenseEffective: row.license_effective,
  };
}

function projectManaged(row: repository.ManagedRow) {
  return {
    listingId: row.listing_id,
    courseVersionId: row.course_version_id,
    title: row.title,
    revision: row.revision,
    supplierId: row.supplier_id,
    distributorId: row.distributor_id,
    priceId: row.price_id,
    currency: row.currency,
    unitAmount: numericText(row.unit_amount),
    agreementState: row.agreement_state,
    listingState: row.listing_state,
    withdrawnAt: instant(row.withdrawn_at),
  };
}

function projectAgreement(row: repository.AgreementRow) {
  return {
    agreementId: row.agreement_id,
    state: row.state,
  };
}

function projectGrant(row: repository.GrantRow) {
  return {
    grantId: row.grant_id,
    assetId: row.asset_id,
    granteeId: row.grantee_id,
    validTo: instant(row.valid_to),
    revokedAt: instant(row.revoked_at),
  };
}

function projectWithdrawal(row: repository.WithdrawalRow) {
  return {
    agreementId: row.agreement_id,
    listingState: row.listing_state,
    withdrawnAt: instant(row.withdrawn_at),
  };
}

function projectOrder(row: repository.OrderRow) {
  return {
    orderId: row.order_id,
    lineId: row.line_id,
    courseVersionId: row.course_version_id,
    priceId: row.price_id,
    currency: row.currency,
    unitAmount: numericText(row.unit_amount),
    state: row.state,
  };
}

function projectFulfillment(row: repository.FulfillmentRow) {
  return {
    orderId: row.order_id,
    lineId: row.line_id,
    licenseId: row.license_id,
    fulfillmentId: row.fulfillment_id,
    courseVersionId: row.course_version_id,
    state: row.state,
  };
}

export function createCurriculumCommerceService(database: Database) {
  function inOrganization<T>(
    credential: string,
    organizationId: string,
    readOnly: boolean,
    work: (sql: Sql, principal: Principal) => Promise<T>,
  ): Promise<T> {
    return withPrincipal(
      database,
      credential,
      readOnly,
      async (sql, principal) => {
        requireCommandAttribution(principal);
        requireOrganizationLevelSelection(principal, organizationId);
        return work(sql, principal);
      },
      organizationId,
    );
  }

  return {
    listCurriculumMarketplace(
      credential: string,
      organizationId: string,
      query: MarketplaceQuery,
    ) {
      return inOrganization(
        credential,
        organizationId,
        true,
        async (sql, principal) => {
          const { limit, after } = pageInput(query);
          const result = await repository.listCurriculumMarketplace(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            query.search ?? null,
            limit + 1,
            after,
          ]);
          const page = pageOf(result.rows, limit, (row) => row.listing_id);
          return {
            items: page.items.map(projectMarketplace),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    listAcquiredCurriculum(
      credential: string,
      organizationId: string,
      query: PageQuery,
    ) {
      return inOrganization(
        credential,
        organizationId,
        true,
        async (sql, principal) => {
          const { limit, after } = pageInput(query);
          const result = await repository.listAcquiredCurriculum(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            limit + 1,
            after,
          ]);
          const page = pageOf(result.rows, limit, (row) => row.license_id);
          return {
            items: page.items.map(projectAcquired),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    listManagedCurriculumListings(
      credential: string,
      organizationId: string,
      query: PageQuery,
    ) {
      return inOrganization(
        credential,
        organizationId,
        true,
        async (sql, principal) => {
          const { limit, after } = pageInput(query);
          const result = await repository.listManagedCurriculumListings(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            limit + 1,
            after,
          ]);
          const page = pageOf(result.rows, limit, (row) => row.listing_id);
          return {
            items: page.items.map(projectManaged),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    grantCurriculumDistributionRight(
      credential: string,
      organizationId: string,
      body: GrantCurriculumDistributionRightBody,
    ) {
      return inOrganization(
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const requestId = deterministicId([
            'grantCurriculumDistributionRight',
            principal.actorPersonId,
            body.idempotencyKey,
          ]);
          const id = (kind: string) =>
            deterministicId(['curriculum', requestId, kind]);
          const result = await repository.grantCurriculumDistributionRight(
            sql,
            [
              principal.sessionId,
              principal.digest,
              organizationId,
              body.distributorId,
              body.assetId,
              id('grant'),
              body.validTo,
            ],
          );
          return projectGrant(requireMutationResult(result.rows));
        },
      );
    },
    revokeCurriculumDistributionRight(
      credential: string,
      organizationId: string,
      grantId: string,
    ) {
      return inOrganization(
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const result = await repository.revokeCurriculumDistributionRight(
            sql,
            [principal.sessionId, principal.digest, organizationId, grantId],
          );
          return projectGrant(requireMutationResult(result.rows));
        },
      );
    },
    proposeCurriculumDistribution(
      credential: string,
      organizationId: string,
      body: ProposeCurriculumDistributionBody,
    ) {
      return inOrganization(
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const requestId = deterministicId([
            'proposeCurriculumDistribution',
            principal.actorPersonId,
            body.idempotencyKey,
          ]);
          const id = (kind: string) =>
            deterministicId(['curriculum', requestId, kind]);
          const result = await repository.proposeCurriculumDistribution(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            body.distributorId,
            body.courseVersionId,
            body.offeringVersionId,
            body.priceId,
            id('agreement'),
            body.mandateValidTo,
            body.licenseValidTo,
            body.revenueShareAgreementId,
          ]);
          return projectAgreement(requireMutationResult(result.rows));
        },
      );
    },
    acceptCurriculumDistribution(
      credential: string,
      organizationId: string,
      agreementId: string,
    ) {
      return inOrganization(
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const result = await repository.acceptCurriculumDistribution(sql, [
            principal.sessionId,
            principal.digest,
            agreementId,
          ]);
          return projectAgreement(requireMutationResult(result.rows));
        },
      );
    },
    withdrawCurriculumListing(
      credential: string,
      organizationId: string,
      agreementId: string,
    ) {
      return inOrganization(
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const result = await repository.withdrawCurriculumListing(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            agreementId,
          ]);
          return projectWithdrawal(requireMutationResult(result.rows));
        },
      );
    },
    submitCurriculumPurchase(
      credential: string,
      organizationId: string,
      body: SubmitCurriculumPurchaseBody,
    ) {
      return inOrganization(
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const requestId = deterministicId([
            'submitCurriculumPurchase',
            principal.actorPersonId,
            body.idempotencyKey,
          ]);
          const id = (kind: string) =>
            deterministicId(['curriculum', requestId, kind]);
          const result = await repository.submitCurriculumPurchase(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            body.agreementId,
            body.priceId,
            id('order'),
            id('line'),
            id('request'),
          ]);
          return projectOrder(requireMutationResult(result.rows));
        },
      );
    },
    fulfillCurriculumPurchase(
      credential: string,
      organizationId: string,
      orderId: string,
      body: FulfillCurriculumPurchaseBody,
    ) {
      return inOrganization(
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const requestId = deterministicId([
            'fulfillCurriculumPurchase',
            principal.actorPersonId,
            body.idempotencyKey,
          ]);
          const id = (kind: string) =>
            deterministicId(['curriculum', requestId, kind]);
          const result = await repository.fulfillCurriculumPurchase(sql, [
            principal.sessionId,
            principal.digest,
            orderId,
            body.lineId,
            id('license'),
            id('fulfillment'),
            id('request'),
          ]);
          return projectFulfillment(requireMutationResult(result.rows));
        },
      );
    },
  };
}
