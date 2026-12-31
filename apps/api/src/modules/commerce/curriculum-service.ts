import type { Database, Sql } from '../../foundation/database.js';
import {
  type Principal,
  withOrganizationLevelPrincipal,
  withOrganizationOrSitePrincipal,
} from '../../foundation/context.js';
import {
  requireMutationResult,
  requireVisibleResult,
} from '../../foundation/errors.js';
import { deterministicId } from '../../foundation/identity.js';
import {
  instant,
  numericText,
  pageInput,
  pageOf,
} from '../../foundation/http.js';
import { ApiError } from '../../foundation/errors.js';
import * as repository from './curriculum-repository.js';
import { abandonPersonalPurchaseRefund } from './repository.js';
import { requireRefundProvider, sendRefund } from './provider-refund.js';
import {
  type PaymentProvider,
  PaymentProviderError,
} from './payment-provider.js';
import { minorUnits } from './payment-worker.js';

/** Currencies the hosted checkout is configured for, as personal purchases. */
const curriculumCheckoutCurrencies = new Set([
  'USD',
  'CAD',
  'EUR',
  'GBP',
  'AUD',
]);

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

export interface RequestCurriculumRefundBody {
  amount?: string;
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

function projectPurchaseReadback(
  row: repository.CurriculumPurchaseReadbackRow,
) {
  return {
    orderId: row.order_id,
    createdAt: instant(row.created_at),
    buyerOrganizationId: row.buyer_organization_id,
    sellerOrganizationId: row.seller_organization_id,
    orderState: row.order_state,
    lineId: row.line_id,
    lineState: row.line_state,
    courseVersionId: row.course_version_id,
    listingId: row.listing_id,
    title: row.title,
    supplierId: row.supplier_id,
    offeringVersionId: row.offering_version_id,
    priceId: row.price_id,
    currency: row.currency,
    unitAmount: numericText(row.unit_amount),
    listingWithdrawnAt: instant(row.listing_withdrawn_at),
    obligationId: row.obligation_id,
    obligationState: row.obligation_state,
    invoiceId: row.invoice_id,
    invoiceLineId: row.invoice_line_id,
    invoiceState: row.invoice_state,
    invoiceLineState: row.invoice_line_state,
    grossAllocated:
      row.gross_allocated === null ? null : numericText(row.gross_allocated),
    refunded: row.refunded === null ? null : numericText(row.refunded),
    netAllocated:
      row.net_allocated === null ? null : numericText(row.net_allocated),
    invoiceOutstanding:
      row.invoice_outstanding === null
        ? null
        : numericText(row.invoice_outstanding),
    fulfillmentId: row.fulfillment_id,
    fulfillmentState: row.fulfillment_state,
    licenseId: row.license_id,
    licenseStatus: row.license_status,
    validFrom: instant(row.valid_from),
    validTo: instant(row.valid_to),
    licenseEffective: row.license_effective,
    paymentReady: row.payment_ready,
  };
}

function projectPurchasePayment(row: repository.CurriculumPaymentRow) {
  return {
    paymentId: row.payment_id,
    orderId: row.order_id,
    buyerOrganizationId: row.buyer_organization_id,
    sellerOrganizationId: row.seller_organization_id,
    paid: numericText(row.paid),
    currency: row.currency,
    settledAt: instant(row.settled_at),
    refundable: numericText(row.refundable),
    refunds: row.refunds.map((refund) => ({
      refundId: refund.refundId,
      amount: numericText(refund.amount),
      state: refund.state,
      occurredAt: instant(refund.occurredAt),
      reconciled: numericText(refund.reconciled),
    })),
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

export interface PublishOfferingPriceBody {
  amount: string;
  currency: string;
  validFrom: string | null;
  idempotencyKey: string;
}

export interface RetireOfferingPriceBody {
  validTo: string | null;
}

export interface ProposeCurriculumRevenueShareBody {
  relationshipId: string;
  supplierShareBps: number;
  validTo: string | null;
  idempotencyKey: string;
}

export interface DecideCurriculumRevenueShareBody {
  decision: 'accepted' | 'rejected' | 'withdrawn';
}

function projectPrice(row: repository.PriceRow) {
  return {
    priceId: row.price_id,
    offeringVersionId: row.offering_version_id,
    amount: numericText(row.amount),
    currency: row.currency,
    validFrom: instant(row.valid_from),
    validTo: instant(row.valid_to),
  };
}

function projectCommercialDecision(row: repository.CommercialDecisionRow) {
  return {
    agreementId: row.agreement_id,
    relationshipId: row.relationship_id,
    revision: row.revision,
    supplierShareBps: row.supplier_share_bps,
    decision: row.decision,
    validFrom: instant(row.valid_from),
    validTo: instant(row.valid_to),
    decidedAt: instant(row.decided_at),
  };
}

function projectCommercialShare(row: repository.CommercialShareRow) {
  return {
    ...projectCommercialDecision(row),
    supplierId: row.supplier_id,
    distributorId: row.distributor_id,
    effective: row.effective,
  };
}

export interface AccrueCurriculumSupplierPayableBody {
  orderId: string;
  paymentId: string;
}

export interface ReviewCurriculumSupplierPayableBody {
  orderId: string;
  paymentId: string;
  action: 'approve' | 'reconcile';
  expectedAmount: string;
  idempotencyKey: string;
}

function projectPayable(row: repository.PayableAccrualRow) {
  return {
    payableId: row.payable_id,
    amount: numericText(row.amount),
    state: row.state,
  };
}

function projectSupplierPayable(row: repository.SupplierPayableRow) {
  return {
    ...projectPayable(row),
    orderId: row.order_id,
    paymentId: row.payment_id,
    agreementId: row.agreement_id,
    supplierId: row.supplier_id,
    distributorId: row.distributor_id,
    courseVersionId: row.course_version_id,
    title: row.title,
    currency: row.currency,
    netCollected: numericText(row.net_collected),
    expectedAmount: numericText(row.expected_amount),
    reconciliationRequired: row.reconciliation_required,
  };
}

export function createCurriculumCommerceService(
  database: Database,
  paymentProvider?: PaymentProvider,
) {
  const inOrganization = <T>(
    credential: string,
    organizationId: string,
    readOnly: boolean,
    work: (sql: Sql, principal: Principal) => Promise<T>,
  ) =>
    withOrganizationLevelPrincipal(
      database,
      credential,
      organizationId,
      readOnly,
      work,
    );
  /** The Marketplace is also open to the leader of one of the sites. */
  const inMarketplace = <T>(
    credential: string,
    organizationId: string,
    readOnly: boolean,
    work: (sql: Sql, principal: Principal) => Promise<T>,
  ) =>
    withOrganizationOrSitePrincipal(
      database,
      credential,
      organizationId,
      readOnly,
      work,
    );

  return {
    /** What the person may do in this organization's Marketplace. */
    getMarketplaceAccess(credential: string, organizationId: string) {
      return inMarketplace(credential, organizationId, true, async (sql) => {
        const row = requireVisibleResult(
          (await repository.myMarketplaceAccess(sql, organizationId)).rows,
        );
        return {
          canBrowse: row.can_browse,
          canOrder: row.can_order,
          canSell: row.can_sell,
        };
      });
    },
    /** Buyer finance opens hosted checkout for the seller's issued invoice.
     * Payment is recorded only from a verified provider event; the seller
     * still fulfills. This response is not payment or license success. */
    async startCurriculumCheckout(
      credential: string,
      organizationId: string,
      orderId: string,
    ) {
      if (!paymentProvider) {
        throw new ApiError(
          503,
          'unavailable',
          'Online payment is unavailable.',
        );
      }
      const terms = await inOrganization(
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const result = await repository.startCurriculumCheckout(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            orderId,
          ]);
          return requireMutationResult(result.rows);
        },
      );
      if (!curriculumCheckoutCurrencies.has(terms.currency)) {
        throw new ApiError(
          422,
          'invalid_precondition',
          'Online payment is not available in this currency.',
        );
      }
      try {
        const receipt = await paymentProvider.createCheckout({
          orderId: terms.order_id,
          amountMinor: minorUnits(terms.total, Number(terms.minor_units)),
          currency: terms.currency.toLowerCase(),
          description: 'Becomuna curriculum license',
          invoiceId: terms.invoice_id,
          idempotencyKey: `checkout/${terms.order_id}/${terms.invoice_id}`,
        });
        return {
          orderId: terms.order_id,
          invoiceId: terms.invoice_id,
          currency: terms.currency,
          total: numericText(terms.total),
          provider: receipt.provider,
          checkoutUrl: receipt.url,
        };
      } catch (error) {
        if (error instanceof PaymentProviderError) {
          throw new ApiError(
            503,
            'unavailable',
            'Online payment is temporarily unavailable.',
          );
        }
        throw error;
      }
    },
    /** Seller finance refunds curriculum another organization paid for
     * online. The license ends only when the settled refund is reconciled. */
    async requestCurriculumRefund(
      credential: string,
      organizationId: string,
      orderId: string,
      body: RequestCurriculumRefundBody,
    ) {
      const provider = requireRefundProvider(paymentProvider);
      const requested = await inOrganization(
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const result = await repository.requestCurriculumRefund(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            orderId,
            deterministicId([
              'curriculum-refund',
              principal.actorPersonId,
              orderId,
              body.idempotencyKey,
            ]),
            body.amount ?? null,
          ]);
          return requireMutationResult(result.rows);
        },
      );
      const state = await sendRefund(provider, requested, () =>
        inOrganization(credential, organizationId, false, (sql, principal) =>
          abandonPersonalPurchaseRefund(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            refundId: requested.refund_id,
          }),
        ),
      );
      return {
        orderId,
        refundId: requested.refund_id,
        amount: numericText(requested.amount),
        currency: requested.currency,
        state,
      };
    },
    listCurriculumPurchasePayments(
      credential: string,
      organizationId: string,
      query: PageQuery,
    ) {
      return inOrganization(
        credential,
        organizationId,
        true,
        async (sql, principal) => {
          const { limit, fetchLimit, after } = pageInput(query);
          const result = await repository.readCurriculumPurchasePayments(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            fetchLimit,
            after,
          ]);
          const page = pageOf(result.rows, limit, (row) => row.payment_id);
          return {
            items: page.items.map(projectPurchasePayment),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    listCurriculumPurchases(
      credential: string,
      organizationId: string,
      query: PageQuery,
    ) {
      return inMarketplace(
        credential,
        organizationId,
        true,
        async (sql, principal) => {
          const { limit, fetchLimit, after } = pageInput(query);
          const result = await repository.readCurriculumPurchases(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            null,
            fetchLimit,
            after,
          ]);
          const page = pageOf(result.rows, limit, (row) => row.order_id);
          return {
            items: page.items.map(projectPurchaseReadback),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    getCurriculumPurchase(
      credential: string,
      organizationId: string,
      orderId: string,
    ) {
      return inMarketplace(
        credential,
        organizationId,
        true,
        async (sql, principal) => {
          const result = await repository.readCurriculumPurchases(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            orderId,
            1,
            null,
          ]);
          return projectPurchaseReadback(requireVisibleResult(result.rows));
        },
      );
    },
    listCurriculumMarketplace(
      credential: string,
      organizationId: string,
      query: MarketplaceQuery,
    ) {
      return inMarketplace(
        credential,
        organizationId,
        true,
        async (sql, principal) => {
          const { limit, fetchLimit, after } = pageInput(query);
          const result = await repository.listCurriculumMarketplace(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            query.search ?? null,
            fetchLimit,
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
      return inMarketplace(
        credential,
        organizationId,
        true,
        async (sql, principal) => {
          const { limit, fetchLimit, after } = pageInput(query);
          const result = await repository.listAcquiredCurriculum(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            fetchLimit,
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
      return inMarketplace(
        credential,
        organizationId,
        true,
        async (sql, principal) => {
          const { limit, fetchLimit, after } = pageInput(query);
          const result = await repository.listManagedCurriculumListings(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            fetchLimit,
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
      return inMarketplace(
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
      return inMarketplace(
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
      return inMarketplace(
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
      return inMarketplace(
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
      return inMarketplace(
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
      return inMarketplace(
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
    publishOfferingPrice(
      credential: string,
      organizationId: string,
      offeringVersionId: string,
      body: PublishOfferingPriceBody,
    ) {
      return inOrganization(
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const priceId = deterministicId([
            'publishOfferingPrice',
            principal.actorPersonId,
            body.idempotencyKey,
          ]);
          const result = await repository.publishOfferingPrice(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            offeringVersionId,
            priceId,
            body.amount,
            body.currency,
            body.validFrom,
          ]);
          return projectPrice(requireMutationResult(result.rows));
        },
      );
    },
    retireOfferingPrice(
      credential: string,
      organizationId: string,
      offeringVersionId: string,
      priceId: string,
      body: RetireOfferingPriceBody,
    ) {
      return inOrganization(
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const result = await repository.retireOfferingPrice(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            offeringVersionId,
            priceId,
            body.validTo,
          ]);
          return projectPrice(requireMutationResult(result.rows));
        },
      );
    },
    listOfferingPrices(
      credential: string,
      organizationId: string,
      offeringVersionId: string,
      query: PageQuery,
    ) {
      return inOrganization(
        credential,
        organizationId,
        true,
        async (sql, principal) => {
          const { limit, fetchLimit, after } = pageInput(query);
          const result = await repository.listOfferingPrices(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            offeringVersionId,
            fetchLimit,
            after,
          ]);
          const page = pageOf(result.rows, limit, (row) => row.price_id);
          return {
            items: page.items.map(projectPrice),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    proposeCurriculumRevenueShare(
      credential: string,
      organizationId: string,
      body: ProposeCurriculumRevenueShareBody,
    ) {
      return inOrganization(
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const agreementId = deterministicId([
            'proposeCurriculumRevenueShare',
            principal.actorPersonId,
            body.idempotencyKey,
          ]);
          const result = await repository.proposeCurriculumRevenueShare(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            body.relationshipId,
            agreementId,
            body.supplierShareBps,
            body.validTo,
          ]);
          return projectCommercialDecision(requireMutationResult(result.rows));
        },
      );
    },
    decideCurriculumRevenueShare(
      credential: string,
      organizationId: string,
      agreementId: string,
      body: DecideCurriculumRevenueShareBody,
    ) {
      return inOrganization(
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const result = await repository.decideCurriculumRevenueShare(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            agreementId,
            body.decision,
          ]);
          return projectCommercialDecision(requireMutationResult(result.rows));
        },
      );
    },
    listCurriculumRevenueShares(
      credential: string,
      organizationId: string,
      query: PageQuery,
    ) {
      return inMarketplace(
        credential,
        organizationId,
        true,
        async (sql, principal) => {
          const { limit, fetchLimit, after } = pageInput(query);
          const result = await repository.listCurriculumRevenueShares(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            fetchLimit,
            after,
          ]);
          const page = pageOf(result.rows, limit, (row) => row.agreement_id);
          return {
            items: page.items.map(projectCommercialShare),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    listCurriculumSupplierPayables(
      credential: string,
      organizationId: string,
      query: PageQuery,
    ) {
      return inOrganization(
        credential,
        organizationId,
        true,
        async (sql, principal) => {
          const { limit, fetchLimit, after } = pageInput(query);
          const result = await repository.listCurriculumSupplierPayables(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            fetchLimit,
            after,
          ]);
          const page = pageOf(result.rows, limit, (row) => row.payable_id);
          return {
            items: page.items.map(projectSupplierPayable),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    accrueCurriculumSupplierPayable(
      credential: string,
      organizationId: string,
      body: AccrueCurriculumSupplierPayableBody,
    ) {
      return inOrganization(
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const payableId = deterministicId([
            'curriculumSupplierPayable',
            body.orderId.toLowerCase(),
            body.paymentId.toLowerCase(),
          ]);
          const result = await repository.accrueCurriculumSupplierPayable(sql, [
            principal.sessionId,
            principal.digest,
            body.orderId,
            body.paymentId,
            payableId,
          ]);
          const accrued = result.rows[0];
          return accrued
            ? projectPayable(accrued)
            : { payableId: null, amount: '0', state: 'no_earnings' };
        },
      );
    },
    reviewCurriculumSupplierPayable(
      credential: string,
      organizationId: string,
      payableId: string,
      body: ReviewCurriculumSupplierPayableBody,
    ) {
      return inOrganization(
        credential,
        organizationId,
        false,
        async (sql, principal) => {
          const requestId = deterministicId([
            'reviewCurriculumSupplierPayable',
            principal.actorPersonId,
            body.idempotencyKey,
          ]);
          const result = await repository.reviewCurriculumSupplierPayable(sql, [
            principal.sessionId,
            principal.digest,
            organizationId,
            body.orderId,
            body.paymentId,
            payableId,
            body.action,
            body.expectedAmount,
            requestId,
          ]);
          const reviewed = requireMutationResult(result.rows);
          return { ...projectPayable(reviewed), reviewId: reviewed.review_id };
        },
      );
    },
  };
}
