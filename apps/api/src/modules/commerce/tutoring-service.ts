import {
  withAttributedPrincipal as withActor,
  type Principal,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import { requireMutationResult } from '../../foundation/errors.js';
import { instant, pageInput, pageOf } from '../../foundation/http.js';
import { deterministicId } from '../../foundation/identity.js';
import type { Page, PurchaseMaterial } from './material-service.js';
import * as repository from './tutoring-repository.js';
import { financePage } from './finance-page-repository.js';

export type PublishTutoring = {
  operationId: string;
  title: string;
  description: string;
  sessionCount: number;
  sessionMinutes: number;
  amount: string;
  currency: string;
  idempotencyKey: string;
};
export type AssignTutor = {
  tutorId: string;
  rate: string;
  idempotencyKey: string;
};
export type ScheduleSession = { startsAt: string; idempotencyKey: string };

const scoped = (principal: Principal, id: string) =>
  [principal.sessionId, principal.digest, id] as const;
const session = (principal: Principal) =>
  [principal.sessionId, principal.digest] as const;
/** Ids that stay the same when one person repeats one command. */
const idsFor =
  (principal: Principal, target: string, key: string) => (purpose: string) =>
    deterministicId([
      `tutoring-${purpose}`,
      principal.actorPersonId,
      target,
      key,
    ]);

/** Tutoring sessions an organization sells, arranges and records. Paying,
 * receipts and refunds use the shared purchase commands. */
export function createTutoringService(database: Database) {
  return {
    publish(credential: string, organizationId: string, body: PublishTutoring) {
      return withActor(database, credential, false, async (sql, principal) => {
        const id = idsFor(principal, organizationId, body.idempotencyKey);
        const result = await repository.publish(
          sql,
          scoped(principal, organizationId),
          {
            materialId: id('package'),
            programId: id('program'),
            programVersionId: id('program-version'),
            offeringId: id('offering'),
            offeringVersionId: id('offering-version'),
            priceId: id('price'),
          },
          body,
        );
        return { packageId: requireMutationResult(result.rows).package_id };
      });
    },
    withdraw(credential: string, organizationId: string, packageId: string) {
      return withActor(database, credential, false, async (sql, principal) => {
        const result = await repository.withdraw(
          sql,
          scoped(principal, organizationId),
          packageId,
        );
        const row = requireMutationResult(result.rows);
        return {
          packageId: row.package_id,
          withdrawnAt: row.withdrawn_at.toISOString(),
        };
      });
    },
    forOrganization(credential: string, organizationId: string, query: Page) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, fetchLimit, after } = pageInput(query);
        const result = await repository.forOrganization(
          sql,
          scoped(principal, organizationId),
          fetchLimit,
          after,
        );
        return pageOf(
          result.rows.map((row) => ({
            packageId: row.package_id,
            title: row.title,
            sessionCount: row.session_count,
            sessionMinutes: row.session_minutes,
            amount: row.amount,
            currency: row.currency,
            sold: row.sold,
            createdAt: row.created_at.toISOString(),
            withdrawnAt: instant(row.withdrawn_at),
          })),
          limit,
          (row) => row.packageId,
        );
      });
    },
    sales(credential: string, organizationId: string, query: Page = {}) {
      return withActor(database, credential, true, async (sql) =>
        financePage(
          sql,
          query,
          organizationId,
          'tutoring',
          async () => (await repository.sales(sql, organizationId, 200)).rows,
          (row) => ({
            orderId: row.order_id,
            title: row.title,
            sessionCount: row.session_count,
            held: row.held,
          }),
        ),
      );
    },
    forSale(credential: string, query: Page) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, fetchLimit, after } = pageInput(query);
        const result = await repository.forSale(
          sql,
          session(principal),
          fetchLimit,
          after,
        );
        return pageOf(
          result.rows.map((row) => ({
            packageId: row.package_id,
            title: row.title,
            description: row.description,
            sellerName: row.seller_name,
            sessionCount: row.session_count,
            sessionMinutes: row.session_minutes,
            priceId: row.price_id,
            amount: row.amount,
            currency: row.currency,
            canBuyForSelf: row.can_buy_for_self,
            children: row.children,
          })),
          limit,
          (row) => row.packageId,
        );
      });
    },
    purchase(credential: string, packageId: string, body: PurchaseMaterial) {
      return withActor(database, credential, false, async (sql, principal) => {
        const id = idsFor(principal, 'purchase', body.idempotencyKey);
        const result = await repository.purchase(
          sql,
          scoped(principal, packageId),
          {
            priceId: body.priceId,
            beneficiaryId: body.beneficiaryId ?? null,
            orderId: id('order'),
            lineId: id('line'),
            requestId: id('request'),
          },
        );
        const row = requireMutationResult(result.rows);
        return {
          orderId: row.order_id,
          lineId: row.line_id,
          offeringVersionId: row.offering_version_id,
          priceId: row.price_id,
          currency: row.currency,
          unitAmount: row.unit_amount,
          quantity: row.quantity,
          state: row.state,
        };
      });
    },
    mine(credential: string, query: Page) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, fetchLimit, after } = pageInput(query);
        const result = await repository.mine(
          sql,
          session(principal),
          fetchLimit,
          after,
        );
        return pageOf(
          result.rows.map((row) => ({
            entitlementId: row.entitlement_id,
            title: row.title,
            learnerId: row.learner_id,
            forName: row.for_name,
            sessionCount: row.session_count,
            sessionMinutes: row.session_minutes,
            held: row.held,
            planned: row.planned,
            tutorName: row.tutor_name,
            nextStartsAt: instant(row.next_starts_at),
          })),
          limit,
          (row) => row.entitlementId,
        );
      });
    },
    toArrange(credential: string, operationId: string, query: Page) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, fetchLimit, after } = pageInput(query);
        const result = await repository.toArrange(
          sql,
          scoped(principal, operationId),
          fetchLimit,
          after,
        );
        return pageOf(
          result.rows.map((row) => ({
            entitlementId: row.entitlement_id,
            title: row.title,
            learnerName: row.learner_name,
            sessionCount: row.session_count,
            sessionMinutes: row.session_minutes,
            boughtAt: row.bought_at.toISOString(),
            currency: row.currency,
            tutorId: row.tutor_id,
            tutorName: row.tutor_name,
            sessions: row.sessions.map((item) => ({
              ...item,
              startsAt: new Date(item.startsAt).toISOString(),
              endsAt: new Date(item.endsAt).toISOString(),
            })),
          })),
          limit,
          (row) => row.entitlementId,
        );
      });
    },
    tutors(credential: string, entitlementId: string) {
      return withActor(database, credential, true, async (sql, principal) => ({
        items: (
          await repository.tutors(sql, scoped(principal, entitlementId))
        ).rows.map((row) => ({ personId: row.person_id, name: row.name })),
      }));
    },
    assign(credential: string, entitlementId: string, body: AssignTutor) {
      return withActor(database, credential, false, async (sql, principal) => {
        const id = idsFor(principal, entitlementId, body.idempotencyKey);
        const result = await repository.assign(
          sql,
          scoped(principal, entitlementId),
          {
            assignmentId: id('assignment'),
            serviceId: id('service'),
            termsId: id('terms'),
            tutorId: body.tutorId,
            rate: body.rate,
          },
        );
        const row = requireMutationResult(result.rows);
        return { assignmentId: row.assignment_id, tutorId: row.tutor_id };
      });
    },
    schedule(credential: string, entitlementId: string, body: ScheduleSession) {
      return withActor(database, credential, false, async (sql, principal) => {
        const id = idsFor(principal, entitlementId, body.idempotencyKey);
        const result = await repository.schedule(
          sql,
          scoped(principal, entitlementId),
          {
            sessionId: id('session'),
            eventId: id('event'),
            engagementId: id('engagement'),
            startsAt: body.startsAt,
          },
        );
        const row = requireMutationResult(result.rows);
        return {
          sessionId: row.session_id,
          startsAt: row.starts_at.toISOString(),
          endsAt: row.ends_at.toISOString(),
        };
      });
    },
    cancel(credential: string, sessionId: string) {
      return withActor(database, credential, false, async (sql, principal) => ({
        sessionId: requireMutationResult(
          (await repository.cancel(sql, scoped(principal, sessionId))).rows,
        ).session_id,
      }));
    },
    hold(credential: string, sessionId: string) {
      return withActor(database, credential, false, async (sql, principal) => {
        const row = requireMutationResult(
          (
            await repository.hold(
              sql,
              scoped(principal, sessionId),
              deterministicId(['tutoring-earning', sessionId]),
            )
          ).rows,
        );
        return { sessionId: row.session_id, state: row.state };
      });
    },
    iTutor(credential: string, query: Page) {
      return withActor(database, credential, true, async (sql, principal) => {
        const { limit, fetchLimit, after } = pageInput(query);
        const result = await repository.iTutor(
          sql,
          session(principal),
          fetchLimit,
          after,
        );
        return pageOf(
          result.rows.map((row) => ({
            sessionId: row.session_id,
            eventId: row.event_id,
            title: row.title,
            learnerName: row.learner_name,
            startsAt: row.starts_at.toISOString(),
            endsAt: row.ends_at.toISOString(),
            state: row.state,
          })),
          limit,
          (row) => row.sessionId,
        );
      });
    },
  };
}
