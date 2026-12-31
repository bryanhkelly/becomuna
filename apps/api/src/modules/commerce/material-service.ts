import {
  withAttributedPrincipal as withActor,
  type Principal,
} from '../../foundation/context.js';
import type { Database } from '../../foundation/database.js';
import {
  ApiError,
  requireMutationResult,
  requireVisibleResult,
} from '../../foundation/errors.js';
import { instant, pageInput, pageOf } from '../../foundation/http.js';
import { deterministicId } from '../../foundation/identity.js';
import { savedFileName } from '../../foundation/file-names.js';
import * as repository from './material-repository.js';
import { financePage } from './finance-page-repository.js';

export type Page = { limit?: number; cursor?: string };
export type PublishMaterial = {
  operationId: string;
  assetId: string;
  title: string;
  description: string;
  fileName: string;
  amount: string;
  currency: string;
  idempotencyKey: string;
};
export type PurchaseMaterial = {
  priceId: string;
  beneficiaryId?: string;
  idempotencyKey: string;
};

const scoped = (principal: Principal, id: string) =>
  [principal.sessionId, principal.digest, id] as const;
const session = (principal: Principal) =>
  [principal.sessionId, principal.digest] as const;

/** What selling files needs of private storage: a link to one file. */
export interface MaterialStorage {
  createDownload(
    object: {
      organizationId: string;
      assetId: string;
      contentType: string;
      size: number;
      sha256: string;
    },
    expiresInSeconds?: number,
    fileName?: string,
  ): string;
}

/** Downloadable files an organization sells. Paying for one, its receipt and
 * its refund use the shared purchase commands. */
export function createMaterialService(
  database: Database,
  storage: MaterialStorage | undefined,
) {
  return {
    publish(credential: string, organizationId: string, body: PublishMaterial) {
      return withActor(database, credential, false, async (sql, principal) => {
        const id = (purpose: string) =>
          deterministicId([
            `material-${purpose}`,
            principal.actorPersonId,
            organizationId,
            body.idempotencyKey,
          ]);
        const result = await repository.publish(
          sql,
          scoped(principal, organizationId),
          {
            materialId: id('listing'),
            programId: id('program'),
            programVersionId: id('program-version'),
            offeringId: id('offering'),
            offeringVersionId: id('offering-version'),
            priceId: id('price'),
          },
          body,
        );
        return { materialId: requireMutationResult(result.rows).material_id };
      });
    },
    withdraw(credential: string, organizationId: string, materialId: string) {
      return withActor(database, credential, false, async (sql, principal) => {
        const result = await repository.withdraw(
          sql,
          scoped(principal, organizationId),
          materialId,
        );
        const row = requireMutationResult(result.rows);
        return {
          materialId: row.material_id,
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
            materialId: row.material_id,
            offeringVersionId: row.offering_version_id,
            title: row.title,
            fileName: row.file_name,
            amount: row.amount,
            currency: row.currency,
            sold: row.sold,
            createdAt: row.created_at.toISOString(),
            withdrawnAt: instant(row.withdrawn_at),
          })),
          limit,
          (row) => row.materialId,
        );
      });
    },
    sales(credential: string, organizationId: string, query: Page = {}) {
      return withActor(database, credential, true, async (sql) =>
        financePage(
          sql,
          query,
          organizationId,
          'materials',
          async () => (await repository.sales(sql, organizationId, 200)).rows,
          (row) => ({
            orderId: row.order_id,
            title: row.title,
            firstDownloadedAt: instant(row.first_downloaded_at),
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
            materialId: row.material_id,
            title: row.title,
            description: row.description,
            sellerName: row.seller_name,
            priceId: row.price_id,
            amount: row.amount,
            currency: row.currency,
            canBuyForSelf: row.can_buy_for_self,
            owned: row.owned,
            children: row.children,
          })),
          limit,
          (row) => row.materialId,
        );
      });
    },
    purchase(credential: string, materialId: string, body: PurchaseMaterial) {
      return withActor(database, credential, false, async (sql, principal) => {
        const id = (purpose: string) =>
          deterministicId([
            `material-purchase-${purpose}`,
            principal.actorPersonId,
            body.idempotencyKey,
          ]);
        const result = await repository.purchase(
          sql,
          scoped(principal, materialId),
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
            materialId: row.material_id,
            title: row.title,
            fileName: row.file_name,
            forName: row.for_name,
            receivedAt: row.received_at.toISOString(),
          })),
          limit,
          (row) => row.entitlementId,
        );
      });
    },
    async download(credential: string, entitlementId: string) {
      if (!storage) {
        throw new ApiError(
          503,
          'unavailable',
          'Private storage is unavailable.',
        );
      }
      return withActor(database, credential, false, async (sql, principal) => {
        const row = requireVisibleResult(
          (await repository.download(sql, scoped(principal, entitlementId)))
            .rows,
        );
        // Signing is synchronous. Complete it before committing the recorded
        // issuance so a signer failure rolls back the download record.
        const url = storage.createDownload(
          {
            organizationId: row.organization_id,
            assetId: row.asset_id,
            contentType: row.content_type,
            size: row.byte_size,
            sha256: row.sha256,
          },
          60,
          savedFileName(row.content_type),
        );
        return { assetId: row.asset_id, url, expiresInSeconds: 60 };
      });
    },
  };
}
