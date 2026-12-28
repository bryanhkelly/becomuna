import type { Database } from '../../foundation/database.js';
import {
  withSessionSql,
  withCommandAttributionBoundary,
} from '../../foundation/context.js';
import { deterministicId } from '../../foundation/identity.js';
import {
  ApiError,
  requireMutationResult,
  requireVisibleResult,
} from '../../foundation/errors.js';
import {
  instant,
  numericText,
  pageOf,
  pageInput,
} from '../../foundation/http.js';
import * as repository from './repository.js';
import { financePage, disputePage } from './finance-page-repository.js';
import type { ProjectionPageQuery } from '../../foundation/projection-page.js';
import {
  PaymentProviderError,
  type PaymentProvider,
} from './payment-provider.js';
import { minorUnits } from './payment-worker.js';

// Hosted checkout currencies with two minor units. Others fail closed until
// their provider minor-unit rules are verified.
const hostedCheckoutCurrencies = new Set(['USD', 'CAD', 'EUR', 'GBP', 'AUD']);

function money(value: string): string {
  return numericText(value);
}

function completionPolicy(row: repository.CompletionPolicyRuleRow) {
  return {
    policyId: row.policy_id,
    code: row.code,
    revision: row.revision,
    requiresCourseCompletion: row.requires_course_completion,
    minimumVerifiedMinutes: row.minimum_verified_minutes,
    requiresFinalGrade: row.requires_final_grade,
  };
}

export function createCommerceService(
  database: Database,
  paymentProvider?: PaymentProvider,
) {
  const service = {
    submitPersonalPurchase(
      credential: string,
      body: { deploymentId: string; priceId: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const requestId = deterministicId([
            'ws08-purchase',
            principal.actorPersonId,
            body.idempotencyKey,
          ]);
          const result = await repository.submitPersonalPurchase(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            deploymentId: body.deploymentId,
            priceId: body.priceId,
            orderId: deterministicId([
              'ws08-order',
              requestId,
              body.deploymentId,
            ]),
            lineId: deterministicId([
              'ws08-line',
              requestId,
              body.deploymentId,
            ]),
            requestId,
          });
          const row = requireMutationResult(result.rows);
          return {
            orderId: row.order_id,
            lineId: row.line_id,
            offeringVersionId: row.offering_version_id,
            priceId: row.price_id,
            currency: row.currency,
            unitAmount: money(row.unit_amount),
            quantity: row.quantity,
            state: row.state,
          };
        },
      );
    },
    submitGuardianPurchase(
      credential: string,
      body: {
        deploymentId: string;
        priceId: string;
        beneficiaryId: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const requestId = deterministicId([
            'ws08-guardian-purchase',
            principal.actorPersonId,
            body.idempotencyKey,
          ]);
          const result = await repository.submitGuardianPurchase(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            deploymentId: body.deploymentId,
            priceId: body.priceId,
            beneficiaryId: body.beneficiaryId,
            orderId: deterministicId([
              'ws08-guardian-order',
              requestId,
              body.deploymentId,
            ]),
            lineId: deterministicId([
              'ws08-guardian-line',
              requestId,
              body.deploymentId,
            ]),
            requestId,
          });
          const row = requireMutationResult(result.rows);
          return {
            orderId: row.order_id,
            lineId: row.line_id,
            offeringVersionId: row.offering_version_id,
            priceId: row.price_id,
            currency: row.currency,
            unitAmount: money(row.unit_amount),
            quantity: row.quantity,
            state: row.state,
          };
        },
      );
    },
    submitInstitutionalPurchase(
      credential: string,
      body: {
        organizationId: string;
        deploymentId: string;
        priceId: string;
        quantity: number;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const requestId = deterministicId([
            'ws08-institutional-purchase',
            principal.actorPersonId,
            body.idempotencyKey,
          ]);
          const result = await repository.submitInstitutionalPurchase(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            organizationId: body.organizationId,
            deploymentId: body.deploymentId,
            priceId: body.priceId,
            quantity: body.quantity,
            orderId: deterministicId([
              'ws08-institutional-order',
              requestId,
              body.organizationId,
            ]),
            lineId: deterministicId([
              'ws08-institutional-line',
              requestId,
              body.organizationId,
            ]),
            requestId,
          });
          const row = requireMutationResult(result.rows);
          return {
            orderId: row.order_id,
            lineId: row.line_id,
            offeringVersionId: row.offering_version_id,
            priceId: row.price_id,
            currency: row.currency,
            unitAmount: money(row.unit_amount),
            quantity: row.quantity,
            state: row.state,
          };
        },
      );
    },
    fulfillFreePersonalPurchase(
      credential: string,
      orderId: string,
      idempotencyKey: string,
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const requestId = deterministicId([
            'ws08-free-fulfillment',
            principal.actorPersonId,
            idempotencyKey,
          ]);
          const result = await repository.fulfillFreePersonalPurchase(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            orderId,
            entitlementId: deterministicId([
              'ws08-entitlement',
              requestId,
              orderId,
            ]),
            fulfillmentId: deterministicId([
              'ws08-fulfillment',
              requestId,
              orderId,
            ]),
            requestId,
          });
          const row = requireMutationResult(result.rows);
          return {
            orderId: row.order_id,
            lineId: row.line_id,
            entitlementId: row.entitlement_id,
            fulfillmentId: row.fulfillment_id,
            offeringVersionId: row.offering_version_id,
            state: row.state,
          };
        },
      );
    },
    fulfillPaidPersonalPurchase(
      credential: string,
      orderId: string,
      idempotencyKey: string,
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const requestId = deterministicId([
            'ws08-paid-fulfillment',
            principal.actorPersonId,
            idempotencyKey,
          ]);
          const result = await repository.fulfillPaidPersonalPurchase(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            orderId,
            entitlementId: deterministicId([
              'ws08-entitlement',
              requestId,
              orderId,
            ]),
            fulfillmentId: deterministicId([
              'ws08-fulfillment',
              requestId,
              orderId,
            ]),
            requestId,
          });
          const row = requireMutationResult(result.rows);
          return {
            orderId: row.order_id,
            lineId: row.line_id,
            entitlementId: row.entitlement_id,
            fulfillmentId: row.fulfillment_id,
            offeringVersionId: row.offering_version_id,
            state: row.state,
          };
        },
      );
    },
    invoicePersonalPurchase(credential: string, orderId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.invoicePersonalPurchase(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            orderId,
            invoiceId: deterministicId(['ws08-invoice', orderId]),
            invoiceLineId: deterministicId(['ws08-invoice-line', orderId]),
            obligationId: deterministicId(['ws08-obligation', orderId]),
          });
          const row = requireMutationResult(result.rows);
          return {
            orderId: row.order_id,
            invoiceId: row.invoice_id,
            invoiceLineId: row.invoice_line_id,
            obligationId: row.obligation_id,
            currency: row.currency,
            total: money(row.total),
            state: row.state,
          };
        },
      );
    },
    allocatePersonalPurchasePayment(
      credential: string,
      orderId: string,
      body: { paymentId: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const requestId = deterministicId([
            'ws08-payment-allocation',
            principal.actorPersonId,
            body.idempotencyKey,
          ]);
          const result = await repository.allocatePersonalPurchasePayment(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            orderId,
            paymentId: body.paymentId,
            allocationId: deterministicId([
              'ws08-allocation',
              requestId,
              orderId,
            ]),
            requestId,
          });
          const row = requireMutationResult(result.rows);
          return {
            allocationId: row.allocation_id,
            invoiceLineId: row.invoice_line_id,
            amount: money(row.amount),
            allocated: money(row.allocated),
            outstanding: money(row.outstanding),
          };
        },
      );
    },

    reconcilePersonalPurchaseRefund(
      credential: string,
      orderId: string,
      body: { refundId: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const requestId = deterministicId([
            'ws08-refund-allocation',
            principal.actorPersonId,
            body.idempotencyKey,
          ]);
          const result = await repository.reconcilePersonalPurchaseRefund(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            orderId,
            refundId: body.refundId,
            allocationId: deterministicId([
              'ws08-refund-allocation-id',
              requestId,
              orderId,
            ]),
            requestId,
          });
          const row = requireMutationResult(result.rows);
          return {
            allocationId: row.allocation_id,
            invoiceLineId: row.invoice_line_id,
            amount: money(row.amount),
            allocated: money(row.allocated),
            outstanding: money(row.outstanding),
          };
        },
      );
    },
    reserveOrReleaseLearnerBenefit(
      credential: string,
      benefitId: string,
      body: {
        enrollmentId: string;
        kind: 'reserve' | 'release';
        quantity: string;
        predecessorId?: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const requestId = deterministicId([
            'ws08-benefit-entry',
            principal.actorPersonId,
            body.idempotencyKey,
          ]);
          const result = await repository.reserveOrReleaseLearnerBenefit(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            benefitId,
            enrollmentId: body.enrollmentId,
            kind: body.kind,
            quantity: body.quantity,
            predecessorId: body.predecessorId ?? null,
            entryId: deterministicId(['ws08-benefit-entry-id', requestId]),
            requestId,
          });
          const row = requireMutationResult(result.rows);
          return {
            entryId: row.entry_id,
            benefitId: row.benefit_id,
            kind: row.kind,
            quantity: money(row.quantity),
            remaining: money(row.remaining),
          };
        },
      );
    },
    entitlements(
      credential: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.myEntitlements(sql, fetchLimit, after);
        const page = pageOf(rows.rows, limit, (row) => row.entitlement_id);
        return {
          items: page.items.map((row) => ({
            id: row.entitlement_id,
            offeringVersionId: row.offering_version_id,
            title: row.title,
            state: row.state,
            validFrom: instant(row.valid_from),
            validTo: instant(row.valid_to),
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    myFunding(credential: string, query: { limit?: number; cursor?: string }) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withCommandAttributionBoundary(
        database,
        credential,
        true,
        async (sql, principal) => {
          const rows = await repository.myFunding(
            sql,
            { sessionId: principal.sessionId, digest: principal.digest },
            fetchLimit,
            after,
          );
          const page = pageOf(rows.rows, limit, (row) => row.benefit_id);
          return {
            items: page.items.map((row) => ({
              id: row.benefit_id,
              learnerId: row.learner_id,
              forName: row.for_name,
              sponsorName: row.sponsor_name,
              programName: row.program_name,
              unit: row.unit,
              currency: row.currency,
              quantity: money(row.quantity),
              remaining: money(row.remaining),
              validTo: instant(row.valid_to),
            })),
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    benefitBalance(credential: string, benefitId: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const result = await repository.myBenefitBalance(sql, benefitId);
        const row = requireVisibleResult(result.rows);
        return {
          id: row.benefit_id,
          unit: row.unit,
          currency: row.currency,
          authorizedQuantity: money(row.authorized_quantity),
          remaining: money(row.remaining),
          validFrom: instant(row.valid_from),
          validTo: instant(row.valid_to),
        };
      });
    },
    invoices(credential: string, query: { limit?: number; cursor?: string }) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.myInvoices(sql, fetchLimit, after);
        const page = pageOf(rows.rows, limit, (row) => row.id);
        return {
          items: page.items.map((row) => ({
            id: row.id,
            issuerId: row.issuer_id,
            currency: row.currency,
            state: row.state,
            issuedAt: instant(row.issued_at),
            total: money(row.total),
            allocated: money(row.allocated),
            outstanding: money(row.outstanding),
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    async invoice(credential: string, invoiceId: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.invoiceDetail(sql, invoiceId);
        const first = rows.rows[0];
        if (!first) {
          throw new ApiError(404, 'not_found', 'The resource was not found.');
        }
        return {
          id: first.invoice_id,
          issuerId: first.issuer_id,
          issuerName: first.issuer_name,
          payerPersonId: first.payer_person_id,
          payerOrganizationId: first.payer_organization_id,
          currency: first.currency,
          state: first.state,
          issuedAt: instant(first.issued_at),
          total: money(first.total),
          allocated: money(first.allocated),
          outstanding: money(first.outstanding),
          lines: rows.rows
            .filter((row) => row.line_id)
            .map((row) => ({
              id: row.line_id,
              description: row.description,
              amount: row.line_amount === null ? null : money(row.line_amount),
              allocated:
                row.line_allocated === null ? null : money(row.line_allocated),
              outstanding:
                row.line_outstanding === null
                  ? null
                  : money(row.line_outstanding),
            })),
        };
      });
    },
    organizationInvoices(
      credential: string,
      organizationId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      // Visibility is enforced by the database: non-finance staff see none.
      return withSessionSql(database, credential, true, async (sql) => {
        const rows = await repository.organizationInvoices(
          sql,
          organizationId,
          fetchLimit,
          after,
        );
        const page = pageOf(rows.rows, limit, (row) => row.id);
        return {
          items: page.items.map((row) => ({
            id: row.id,
            issuerId: row.issuer_id,
            issuerName: row.issuer_name,
            payerOrganizationId: row.payer_organization_id,
            payerName: row.payer_name,
            currency: row.currency,
            state: row.state,
            issuedAt: instant(row.issued_at),
            total: money(row.total),
            allocated: money(row.allocated),
            outstanding: money(row.outstanding),
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    publishFundingOpportunity(
      credential: string,
      body: {
        sponsorId: string;
        reference: string;
        title: string;
        amount: string;
        currency: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const requestId = deterministicId([
            'ws08-funding-opportunity',
            principal.actorPersonId,
            body.idempotencyKey,
          ]);
          const result = await repository.publishFundingOpportunity(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            sponsorId: body.sponsorId,
            programId: deterministicId(['ws08-funding-program', requestId]),
            versionId: deterministicId(['ws08-funding-version', requestId]),
            opportunityId: deterministicId([
              'ws08-funding-opportunity',
              requestId,
            ]),
            reference: body.reference,
            title: body.title,
            amount: body.amount,
            currency: body.currency,
          });
          const row = requireMutationResult(result.rows);
          return {
            opportunityId: row.opportunity_id,
            programVersionId: row.program_version_id,
            state: row.state,
          };
        },
      );
    },
    submitFundingApplication(
      credential: string,
      body: {
        opportunityId: string;
        applicantOrganizationId: string;
        amount: string;
        currency: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.submitFundingApplication(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            opportunityId: body.opportunityId,
            applicationId: deterministicId([
              'ws08-funding-application',
              principal.actorPersonId,
              body.idempotencyKey,
            ]),
            applicantId: body.applicantOrganizationId,
            amount: body.amount,
            currency: body.currency,
          });
          const row = requireMutationResult(result.rows);
          return {
            applicationId: row.application_id,
            opportunityId: row.opportunity_id,
            state: row.state,
          };
        },
      );
    },
    awardFundingApplication(
      credential: string,
      applicationId: string,
      body: {
        deploymentId: string;
        amount: string;
        learnerId: string;
        quantity: string;
        unit: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const requestId = deterministicId([
            'ws08-funding-award',
            principal.actorPersonId,
            body.idempotencyKey,
          ]);
          const result = await repository.awardFundingApplication(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            applicationId,
            awardId: deterministicId(['ws08-award', requestId]),
            allocationId: deterministicId(['ws08-allocation', requestId]),
            deploymentId: body.deploymentId,
            amount: body.amount,
            benefitId: deterministicId(['ws08-benefit', requestId]),
            learnerId: body.learnerId,
            quantity: body.quantity,
            unit: body.unit,
          });
          const row = requireMutationResult(result.rows);
          return {
            awardId: row.award_id,
            allocationId: row.allocation_id,
            benefitId: row.benefit_id,
            state: row.state,
          };
        },
      );
    },
    submitFundingClaim(
      credential: string,
      body: {
        allocationId: string;
        amount: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const requestId = deterministicId([
            'ws08-funding-claim',
            principal.actorPersonId,
            body.idempotencyKey,
          ]);
          const result = await repository.submitFundingClaim(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            allocationId: body.allocationId,
            claimId: deterministicId(['ws08-claim', requestId]),
            amount: body.amount,
            budgetId: deterministicId(['ws08-budget', requestId]),
            requestId,
          });
          const row = requireMutationResult(result.rows);
          return {
            claimId: row.claim_id,
            allocationId: row.allocation_id,
            state: row.state,
            amount: money(row.amount),
          };
        },
      );
    },
    reconcileFundingDisbursement(
      credential: string,
      claimId: string,
      body: {
        amount: string;
        reference: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.reconcileFundingDisbursement(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            claimId,
            disbursementId: deterministicId([
              'ws08-disbursement',
              principal.actorPersonId,
              body.idempotencyKey,
            ]),
            amount: body.amount,
            reference: body.reference,
          });
          const row = requireMutationResult(result.rows);
          return {
            disbursementId: row.disbursement_id,
            claimId: row.claim_id,
            state: row.state,
            amount: money(row.amount),
          };
        },
      );
    },
    requestProfessionalService(
      credential: string,
      body: {
        operationId: string;
        deploymentId: string;
        learnerId: string;
        summary: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const requestId = deterministicId([
            'ws08-pro-request',
            principal.actorPersonId,
            body.idempotencyKey,
          ]);
          const result = await repository.requestProfessionalService(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            requestId,
            operationId: body.operationId,
            deploymentId: body.deploymentId,
            learnerId: body.learnerId,
            capabilityId: deterministicId(['ws08-capability', requestId]),
            summary: body.summary,
          });
          const row = requireMutationResult(result.rows);
          return {
            requestId: row.request_id,
            operationId: row.operation_id,
            state: row.state,
          };
        },
      );
    },
    matchProfessionalEngagement(
      credential: string,
      requestId: string,
      body: {
        providerId: string;
        ownerId: string;
        rate: string;
        currency: string;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const key = deterministicId([
            'ws08-pro-match',
            principal.actorPersonId,
            body.idempotencyKey,
          ]);
          const result = await repository.matchProfessionalEngagement(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            requestId,
            engagementId: deterministicId(['ws08-engagement', key]),
            offeringId: deterministicId(['ws08-pro-offering', key]),
            providerId: body.providerId,
            ownerId: body.ownerId,
            termsId: deterministicId(['ws08-pro-terms', key]),
            rate: body.rate,
            currency: body.currency,
          });
          const row = requireMutationResult(result.rows);
          return {
            engagementId: row.engagement_id,
            requestId: row.request_id,
            state: row.state,
          };
        },
      );
    },
    completeProfessionalEngagement(
      credential: string,
      engagementId: string,
      body: {
        quantity: string;
        amount: string;
        evidenceId?: string | null;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.completeProfessionalEngagement(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            engagementId,
            earningId: deterministicId([
              'ws08-earning',
              principal.actorPersonId,
              body.idempotencyKey,
            ]),
            quantity: body.quantity,
            amount: body.amount,
            evidenceId: body.evidenceId ?? null,
          });
          const row = requireMutationResult(result.rows);
          return {
            engagementId: row.engagement_id,
            earningId: row.earning_id,
            state: row.state,
            amount: money(row.amount),
          };
        },
      );
    },
    cancelSubscription(credential: string, subscriptionId: string) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.cancelSubscription(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            subscriptionId,
          });
          const row = requireMutationResult(result.rows);
          return {
            subscriptionId: row.subscription_id,
            state: row.state,
            endsAt: instant(row.ends_at),
          };
        },
      );
    },
    issueContentLicense(
      credential: string,
      body: {
        courseVersionId: string;
        licenseeId: string;
        validFrom: string;
        validTo?: string | null;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.issueContentLicense(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            licenseId: deterministicId([
              'ws08-license',
              principal.actorPersonId,
              body.idempotencyKey,
            ]),
            courseVersionId: body.courseVersionId,
            licenseeId: body.licenseeId,
            validFrom: new Date(body.validFrom),
            validTo: body.validTo ? new Date(body.validTo) : null,
          });
          const row = requireMutationResult(result.rows);
          return {
            licenseId: row.license_id,
            status: row.status,
            validTo: row.valid_to === null ? null : instant(row.valid_to),
          };
        },
      );
    },
    publishCompletionPolicy(
      credential: string,
      body: {
        ownerId: string;
        code: string;
        revision: number;
        requiresCourseCompletion: boolean;
        requiresVerifiedTime: boolean;
        minimumVerifiedMinutes?: number | null;
        rules?: Record<string, unknown>;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.publishCompletionPolicy(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            ownerId: body.ownerId,
            policyId: deterministicId([
              'ws04-completion-policy',
              principal.actorPersonId,
              body.idempotencyKey,
            ]),
            code: body.code,
            revision: body.revision,
            requiresCourse: body.requiresCourseCompletion,
            requiresTime: body.requiresVerifiedTime,
            minimumMinutes: body.minimumVerifiedMinutes ?? null,
            rules: body.rules ?? {},
          });
          const row = requireMutationResult(result.rows);
          return {
            policyId: row.policy_id,
            code: row.code,
            revision: row.revision,
            state: row.state,
          };
        },
      );
    },
    adoptClassCompletionPolicy(
      credential: string,
      classId: string,
      body: { policyId: string; idempotencyKey: string; validFrom?: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.adoptClassCompletionPolicy(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            adoptionId: deterministicId([
              'ws04-completion-adoption',
              principal.actorPersonId,
              body.idempotencyKey,
            ]),
            classId,
            policyId: body.policyId,
            // The database sets an omitted date, so a retry finds the same one.
            validFrom: body.validFrom ? new Date(body.validFrom) : null,
          });
          const row = requireMutationResult(result.rows);
          return {
            adoptionId: row.adoption_id,
            classId: row.class_id,
            policyId: row.policy_id,
            validFrom: instant(row.valid_from),
          };
        },
      );
    },
    classCompletion(credential: string, classId: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const settings = requireVisibleResult(
          (await repository.classCompletionSettings(sql, classId)).rows,
        );
        const manages = settings.authority === 'manage';
        const options = manages
          ? (await repository.classCompletionPolicyOptions(sql, classId)).rows
          : [];
        return {
          canManage: manages,
          hasFinalGradeCheckpoint: settings.has_final_checkpoint,
          policy:
            settings.policy_id === null
              ? null
              : completionPolicy({
                  ...settings,
                  policy_id: settings.policy_id,
                }),
          policyOptions: options.map(completionPolicy),
        };
      });
    },
    classCompletionLearners(
      credential: string,
      classId: string,
      query: { limit?: number; cursor?: string },
    ) {
      const { limit, fetchLimit, after } = pageInput(query);
      return withSessionSql(database, credential, true, async (sql) => {
        requireVisibleResult(
          (await repository.classCompletionSettings(sql, classId)).rows,
        );
        const rows = await repository.classCompletionLearners(
          sql,
          classId,
          fetchLimit,
          after,
        );
        const page = pageOf(rows.rows, limit, (row) => row.class_enrollment_id);
        return {
          items: page.items.map((row) => ({
            classEnrollmentId: row.class_enrollment_id,
            personId: row.person_id,
            givenName: row.given_name,
            familyName: row.family_name,
            state: row.state,
            // Null until the class has a completion policy to check against.
            evidence:
              row.missing === null
                ? null
                : {
                    activityCount: row.activity_count ?? 0,
                    completedActivityCount: row.completed_activity_count ?? 0,
                    verifiedMinutes: numericText(row.verified_minutes ?? '0'),
                    finalGradeRecorded: row.final_grade_recorded ?? false,
                    missing: row.missing,
                  },
            completion:
              row.outcome_id === null || row.completed_at === null
                ? null
                : {
                    outcomeId: row.outcome_id,
                    completedAt: instant(row.completed_at),
                    awardActive: row.award_active,
                  },
            reversedAt:
              row.reversed_at === null ? null : instant(row.reversed_at),
            reversalReason: row.reversal_reason,
          })),
          nextCursor: page.nextCursor,
        };
      });
    },
    reverseClassCompletion(
      credential: string,
      classEnrollmentId: string,
      body: { outcomeId: string; reason: string; idempotencyKey: string },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.reverseClassCompletion(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            classEnrollmentId,
            outcomeId: body.outcomeId,
            reversalId: deterministicId([
              'class-completion-reversal',
              principal.actorPersonId,
              body.idempotencyKey,
            ]),
            reason: body.reason,
          });
          const row = requireMutationResult(result.rows);
          return {
            reversalId: row.reversal_id,
            classEnrollmentId: row.class_enrollment_id,
            state: row.state,
          };
        },
      );
    },
    recordClassCompletion(
      credential: string,
      classEnrollmentId: string,
      body: {
        policyId: string;
        result?: Record<string, unknown>;
        idempotencyKey: string;
      },
    ) {
      return withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const result = await repository.recordClassCompletion(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            classEnrollmentId,
            outcomeId: deterministicId([
              'ws04-completion',
              principal.actorPersonId,
              body.idempotencyKey,
            ]),
            policyId: body.policyId,
            result: body.result ?? {},
          });
          const row = requireMutationResult(result.rows);
          return {
            outcomeId: row.outcome_id,
            classEnrollmentId: row.class_enrollment_id,
            kind: row.kind,
            policyId: row.policy_id,
          };
        },
      );
    },
    deploymentPurchasePrices(credential: string, deploymentId: string) {
      return withSessionSql(database, credential, true, async (sql) => {
        const result = await repository.deploymentPurchasePrices(
          sql,
          deploymentId,
        );
        const seat = await repository.deploymentHasOpenSeat(sql, deploymentId);
        return {
          seatsAvailable: seat.rows[0]?.open === true,
          items: result.rows.map((row) => ({
            priceId: row.price_id,
            amount: money(row.amount),
            currency: row.currency,
            validTo: instant(row.valid_to),
          })),
          policies: paymentProvider?.policies ?? null,
        };
      });
    },
    /** Issue the buyer's invoice if needed and open a hosted checkout for
     * exactly its total. Payment is recorded only from a verified provider
     * event; this response is not payment or enrollment success. */
    async startPersonalPurchaseCheckout(credential: string, orderId: string) {
      if (!paymentProvider) {
        throw new ApiError(
          503,
          'unavailable',
          'Online payment is unavailable.',
        );
      }
      const seat = await withSessionSql(database, credential, true, (sql) =>
        repository.purchaseOrderHasOpenSeat(sql, orderId),
      );
      if (seat.rows[0]?.open === false) {
        throw new ApiError(
          409,
          'conflict',
          'This opportunity is full. No payment was taken.',
        );
      }
      const issued = await service.invoicePersonalPurchase(credential, orderId);
      const invoice = await service.invoice(credential, issued.invoiceId);
      if (invoice.payerOrganizationId || !invoice.payerPersonId) {
        throw new ApiError(
          422,
          'invalid_precondition',
          'Online payment supports personal purchases only.',
        );
      }
      if (
        invoice.state !== 'issued' ||
        !/^0(?:\.0+)?$/.test(invoice.allocated)
      ) {
        throw new ApiError(
          409,
          'conflict',
          'This invoice already has payments or is no longer open.',
        );
      }
      if (!hostedCheckoutCurrencies.has(issued.currency)) {
        throw new ApiError(
          422,
          'invalid_precondition',
          'Online payment is not available in this currency.',
        );
      }
      try {
        const receipt = await paymentProvider.createCheckout({
          orderId,
          amountMinor: minorUnits(issued.total, 2),
          currency: issued.currency.toLowerCase(),
          description: 'Becomuna purchase',
          invoiceId: issued.invoiceId,
          idempotencyKey: `checkout/${orderId}/${issued.invoiceId}`,
        });
        return {
          orderId,
          invoiceId: issued.invoiceId,
          currency: issued.currency,
          total: issued.total,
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
    organizationPurchasePayments(
      credential: string,
      organizationId: string,
      query: ProjectionPageQuery = {},
    ) {
      return withSessionSql(database, credential, true, async (sql) =>
        financePage(
          sql,
          query,
          organizationId,
          'payments',
          async () =>
            (
              await repository.organizationPurchasePayments(
                sql,
                organizationId,
                200,
              )
            ).rows,
          (row) => ({
            orderId: row.order_id,
            invoiceId: row.invoice_id,
            buyerPersonId: row.buyer_person_id,
            lineState: row.line_state,
            paymentId: row.payment_id,
            paymentReference: row.payment_reference,
            paid: money(row.paid),
            currency: row.currency,
            settledAt: instant(row.settled_at),
            refundable: money(row.refundable),
            refunds: row.refunds.map((refund) => ({
              refundId: refund.refundId,
              amount: money(refund.amount),
              state: refund.state,
              occurredAt: instant(refund.occurredAt),
              reconciled: money(refund.reconciled),
            })),
          }),
        ),
      );
    },
    organizationPurchaseDisputes(
      credential: string,
      organizationId: string,
      query: ProjectionPageQuery = {},
    ) {
      return withSessionSql(database, credential, true, async (sql) =>
        disputePage(
          sql,
          query,
          organizationId,
          async () =>
            (
              await repository.organizationPurchaseDisputes(
                sql,
                organizationId,
                200,
              )
            ).rows,
          (row) => ({
            disputeId: row.dispute_id,
            orderId: row.order_id,
            paymentId: row.payment_id,
            paymentReference: row.payment_reference,
            amount: money(row.amount),
            currency: row.currency,
            reason: row.reason,
            state: row.state,
            evidenceDueBy: instant(row.evidence_due_by),
            openedAt: instant(row.opened_at),
            closedAt: instant(row.closed_at),
            updatedAt: instant(row.updated_at),
          }),
        ),
      );
    },
    /** Seller payout account in the configured provider scope. Visible only
     * with finance authority; `available` is false when payouts are not
     * configured. */
    payoutAccount(credential: string, organizationId: string) {
      const payouts = paymentProvider?.payouts;
      if (!payouts) {
        return Promise.resolve({ available: false, account: null });
      }
      return withSessionSql(database, credential, true, async (sql) => {
        const result = await repository.organizationPayoutAccount(
          sql,
          organizationId,
          { provider: paymentProvider.name, account: payouts.account },
        );
        const row = result.rows[0];
        return {
          available: true,
          account: row
            ? {
                accountId: row.account_id,
                state: row.state,
                payoutsEnabled: row.payouts_enabled,
                feeBasisPoints: row.fee_basis_points,
                updatedAt: instant(row.updated_at),
              }
            : null,
        };
      });
    },
    organizationSellerTransfers(
      credential: string,
      organizationId: string,
      query: ProjectionPageQuery = {},
    ) {
      return withSessionSql(database, credential, true, async (sql) =>
        financePage(
          sql,
          query,
          organizationId,
          'sellerTransfers',
          async () =>
            (
              await repository.organizationSellerTransfers(
                sql,
                organizationId,
                200,
              )
            ).rows,
          (row) => ({
            transferId: row.transfer_id,
            orderId: row.order_id,
            paymentReference: row.payment_reference,
            transferReference: row.transfer_reference,
            gross: money(row.gross),
            fee: money(row.fee),
            net: money(row.net),
            reversed: money(row.reversed),
            supplierShare: money(row.supplier_share),
            currency: row.currency,
            createdAt: instant(row.created_at),
          }),
        ),
      );
    },
    /** What Becomuna paid the organization as a curriculum supplier: its
     * accepted share of each distributor's sale, and the part taken back for
     * later refunds and lost disputes. Finance authority only. */
    organizationSupplierTransfers(
      credential: string,
      organizationId: string,
      query: ProjectionPageQuery = {},
    ) {
      return withSessionSql(database, credential, true, async (sql) =>
        financePage(
          sql,
          query,
          organizationId,
          'supplierTransfers',
          async () =>
            (
              await repository.organizationSupplierTransfers(
                sql,
                organizationId,
                200,
              )
            ).rows,
          (row) => ({
            transferId: row.transfer_id,
            orderId: row.order_id,
            payableId: row.payable_id,
            distributorId: row.distributor_id,
            courseVersionId: row.course_version_id,
            title: row.title,
            transferReference: row.transfer_reference,
            amount: money(row.amount),
            reversed: money(row.reversed),
            currency: row.currency,
            createdAt: instant(row.created_at),
          }),
        ),
      );
    },
    /** Seller finance opens (once) the organization's connected provider
     * account and receives a single-use onboarding page. The account is
     * usable for payouts only after the worker reads it back as enabled. */
    async startPayoutOnboarding(credential: string, organizationId: string) {
      const payouts = paymentProvider?.payouts;
      if (!paymentProvider || !payouts) {
        throw new ApiError(
          503,
          'unavailable',
          'Seller payouts are unavailable.',
        );
      }
      const scope = {
        provider: paymentProvider.name,
        account: payouts.account,
      };
      const existing = await withSessionSql(
        database,
        credential,
        true,
        async (sql) => {
          const allowed = await repository.canManagePayouts(
            sql,
            organizationId,
          );
          if (allowed.rows[0]?.allowed !== true) {
            throw new ApiError(404, 'not_found', 'Organization not found.');
          }
          const found = await repository.organizationPayoutAccount(
            sql,
            organizationId,
            scope,
          );
          return found.rows[0]?.external_id;
        },
      );
      try {
        let reference = existing;
        if (!reference) {
          const created = await payouts.createAccount(organizationId);
          reference = await withCommandAttributionBoundary(
            database,
            credential,
            false,
            async (sql, principal) => {
              const result = await repository.recordSellerPayoutAccount(sql, {
                sessionId: principal.sessionId,
                digest: principal.digest,
                organizationId,
                provider: scope.provider,
                account: scope.account,
                reference: created.reference,
                feeBasisPoints: payouts.feeBasisPoints,
                accountId: deterministicId([
                  'payout-account',
                  organizationId,
                  scope.provider,
                  scope.account,
                ]),
              });
              return requireMutationResult(result.rows).external_id;
            },
          );
        }
        const link = await payouts.createOnboardingLink(
          reference,
          organizationId,
        );
        return { onboardingUrl: link.url };
      } catch (error) {
        if (error instanceof PaymentProviderError) {
          throw new ApiError(
            503,
            'unavailable',
            'The payout provider is temporarily unavailable. Try again.',
          );
        }
        throw error;
      }
    },
    /** Seller finance requests a provider refund of a hosted-checkout
     * purchase. The refund settles only from a verified provider event, and
     * access is revoked only by refund reconciliation. */
    async requestPersonalPurchaseRefund(
      credential: string,
      orderId: string,
      body: { amount?: string; idempotencyKey: string },
    ) {
      if (!paymentProvider) {
        throw new ApiError(
          503,
          'unavailable',
          'Online refunds are unavailable.',
        );
      }
      const requested = await withCommandAttributionBoundary(
        database,
        credential,
        false,
        async (sql, principal) => {
          const refundId = deterministicId([
            'provider-refund',
            principal.actorPersonId,
            orderId,
            body.idempotencyKey,
          ]);
          const result = await repository.requestPersonalPurchaseRefund(sql, {
            sessionId: principal.sessionId,
            digest: principal.digest,
            orderId,
            refundId,
            amount: body.amount ?? null,
          });
          return requireMutationResult(result.rows);
        },
      );
      const amount = money(requested.amount);
      const response = {
        orderId,
        refundId: requested.refund_id,
        amount,
        currency: requested.currency,
        state: requested.state,
      };
      if (requested.state !== 'pending') return response;
      try {
        const receipt = await paymentProvider.createRefund({
          refundId: requested.refund_id,
          paymentReference: requested.payment_reference,
          amountMinor: minorUnits(requested.amount, requested.minor_units),
          currency: requested.currency.toLowerCase(),
          idempotencyKey: `refund/${requested.refund_id}`,
        });
        return {
          ...response,
          state: receipt.state === 'failed' ? 'failed' : 'pending',
        };
      } catch (error) {
        if (!(error instanceof PaymentProviderError)) throw error;
        if (error.code === 'unconfirmed') {
          throw new ApiError(
            503,
            'unavailable',
            'The refund outcome is not confirmed yet. Retry with the same request.',
          );
        }
        await withCommandAttributionBoundary(
          database,
          credential,
          false,
          (sql, principal) =>
            repository.abandonPersonalPurchaseRefund(sql, {
              sessionId: principal.sessionId,
              digest: principal.digest,
              refundId: requested.refund_id,
            }),
        );
        throw new ApiError(
          422,
          'invalid_precondition',
          'The payment provider declined this refund.',
        );
      }
    },
  };
  return service;
}
