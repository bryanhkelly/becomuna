import { randomUUID } from 'node:crypto';
import type { Database } from '../../foundation/database.js';
import type { SellerPayoutProvider } from './payment-provider.js';
import { minorUnits } from './payment-worker.js';

export interface PendingSellerTransfer {
  paymentId: string;
  paymentReference: string;
  payoutAccountId: string;
  destination: string;
  gross: string;
  fee: string;
  net: string;
  currency: string;
  minorUnits: number;
}

export interface PendingTransferReversal {
  /** A settled refund, or a dispute lost after the transfer. */
  source: 'refund' | 'dispute';
  sourceId: string;
  transferId: string;
  transferReference: string;
  amount: string;
  currency: string;
  minorUnits: number;
}

/** Payment worker commands for seller payouts, bound to one provider scope. */
export interface SellerPayoutRepository {
  accountsToRefresh(limit: number): Promise<string[]>;
  recordAccountStatus(
    reference: string,
    payoutsEnabled: boolean,
    detailsSubmitted: boolean,
  ): Promise<string>;
  pendingTransfers(
    holdHours: number,
    limit: number,
  ): Promise<PendingSellerTransfer[]>;
  recordTransfer(item: PendingSellerTransfer, reference: string): Promise<void>;
  pendingReversals(limit: number): Promise<PendingTransferReversal[]>;
  recordReversal(
    item: PendingTransferReversal,
    reference: string | null,
  ): Promise<void>;
}

export function createSellerPayoutRepository(
  database: Database,
  scope: { provider: string; account: string },
): SellerPayoutRepository {
  return {
    accountsToRefresh(limit) {
      return database.run({ readOnly: true }, async (sql) => {
        const result = await sql.query<{ external_id: string }>(
          `SELECT external_id
           FROM becomuna_auth.seller_payout_accounts_to_refresh($1,$2,$3)`,
          [scope.provider, scope.account, limit],
        );
        return result.rows.map((row) => row.external_id);
      });
    },
    recordAccountStatus(reference, payoutsEnabled, detailsSubmitted) {
      return database.run({ readOnly: false }, async (sql) => {
        const result = await sql.query<{ state: string }>(
          `SELECT state FROM becomuna_auth.record_seller_payout_account_status($1,$2,$3,$4,$5)`,
          [
            scope.provider,
            scope.account,
            reference,
            payoutsEnabled,
            detailsSubmitted,
          ],
        );
        return result.rows[0]?.state ?? 'onboarding';
      });
    },
    pendingTransfers(holdHours, limit) {
      return database.run({ readOnly: true }, async (sql) => {
        const result = await sql.query<{
          payment_id: string;
          payment_reference: string;
          payout_account_id: string;
          destination: string;
          gross: string;
          fee: string;
          net: string;
          currency: string;
          minor_units: number;
        }>(
          `SELECT payment_id, payment_reference, payout_account_id, destination,
                  gross::text, fee::text, net::text, currency, minor_units
           FROM becomuna_auth.pending_seller_transfers($1,$2,$3,$4)`,
          [scope.provider, scope.account, holdHours, limit],
        );
        return result.rows.map((row) => ({
          paymentId: row.payment_id,
          paymentReference: row.payment_reference,
          payoutAccountId: row.payout_account_id,
          destination: row.destination,
          gross: row.gross,
          fee: row.fee,
          net: row.net,
          currency: row.currency,
          minorUnits: row.minor_units,
        }));
      });
    },
    recordTransfer(item, reference) {
      return database.run({ readOnly: false }, async (sql) => {
        await sql.query(
          `SELECT transfer_id FROM becomuna_auth.record_seller_transfer(
             $1,$2,$3,$4,$5,$6::numeric,$7::numeric,$8::numeric,$9)`,
          [
            scope.provider,
            scope.account,
            item.paymentId,
            item.payoutAccountId,
            reference,
            item.gross,
            item.fee,
            item.net,
            randomUUID(),
          ],
        );
      });
    },
    pendingReversals(limit) {
      return database.run({ readOnly: true }, async (sql) => {
        type Row = {
          source_id: string;
          transfer_id: string;
          transfer_reference: string;
          amount: string;
          currency: string;
          minor_units: number;
        };
        const columns = `transfer_id, transfer_reference, amount::text, currency, minor_units`;
        const refunds = await sql.query<Row>(
          `SELECT refund_id AS source_id, ${columns}
           FROM becomuna_auth.pending_transfer_reversals($1,$2,$3)`,
          [scope.provider, scope.account, limit],
        );
        const disputes = await sql.query<Row>(
          `SELECT dispute_id AS source_id, ${columns}
           FROM becomuna_auth.pending_dispute_reversals($1,$2,$3)`,
          [scope.provider, scope.account, limit],
        );
        const item = (source: 'refund' | 'dispute') => (row: Row) => ({
          source,
          sourceId: row.source_id,
          transferId: row.transfer_id,
          transferReference: row.transfer_reference,
          amount: row.amount,
          currency: row.currency,
          minorUnits: row.minor_units,
        });
        return [
          ...refunds.rows.map(item('refund')),
          ...disputes.rows.map(item('dispute')),
        ];
      });
    },
    recordReversal(item, reference) {
      return database.run({ readOnly: false }, async (sql) => {
        await sql.query(
          item.source === 'refund'
            ? `SELECT reversal_id FROM becomuna_auth.record_transfer_reversal(
                 $1,$2,$3,$4,$5::numeric,$6)`
            : `SELECT reversal_id FROM becomuna_auth.record_dispute_reversal(
                 $1,$2,$3,$4,$5::numeric,$6)`,
          [
            scope.provider,
            scope.account,
            item.sourceId,
            reference,
            item.amount,
            randomUUID(),
          ],
        );
      });
    },
  };
}

export interface PayoutReport {
  accounts: { refreshed: number; failed: number };
  transfers: { sent: string[]; failed: string[] };
  reversals: { sent: string[]; failed: string[] };
  alert: boolean;
}

function isZero(amount: string): boolean {
  return /^0(?:\.0+)?$/.test(amount);
}

/** One payout pass: read back seller accounts, transfer each due sale's net
 * share and reverse the seller share of later refunds and lost disputes. Provider calls carry
 * idempotency keys derived from the payment or refund, so a pass that fails
 * between the provider call and the record is completed by the next pass. */
export async function runSellerPayouts(
  repository: SellerPayoutRepository,
  payouts: SellerPayoutProvider,
  options: { holdHours: number; limit?: number },
): Promise<PayoutReport> {
  const limit = options.limit ?? 100;
  const report: PayoutReport = {
    accounts: { refreshed: 0, failed: 0 },
    transfers: { sent: [], failed: [] },
    reversals: { sent: [], failed: [] },
    alert: false,
  };
  for (const reference of await repository.accountsToRefresh(limit)) {
    try {
      const status = await payouts.readAccount(reference);
      await repository.recordAccountStatus(
        reference,
        status.payoutsEnabled,
        status.detailsSubmitted,
      );
      report.accounts.refreshed += 1;
    } catch {
      report.accounts.failed += 1;
    }
  }
  for (const item of await repository.pendingTransfers(
    options.holdHours,
    limit,
  )) {
    try {
      const transfer = await payouts.createTransfer({
        paymentId: item.paymentId,
        paymentReference: item.paymentReference,
        destination: item.destination,
        amountMinor: minorUnits(item.net, item.minorUnits),
        currency: item.currency.toLowerCase(),
      });
      await repository.recordTransfer(item, transfer.reference);
      report.transfers.sent.push(item.paymentId);
    } catch {
      report.transfers.failed.push(item.paymentId);
    }
  }
  for (const item of await repository.pendingReversals(limit)) {
    try {
      if (isZero(item.amount)) {
        await repository.recordReversal(item, null);
        continue;
      }
      const reversal = await payouts.createTransferReversal({
        ...(item.source === 'refund'
          ? { refundId: item.sourceId }
          : { disputeId: item.sourceId }),
        transferReference: item.transferReference,
        amountMinor: minorUnits(item.amount, item.minorUnits),
      });
      await repository.recordReversal(item, reversal.reference);
      report.reversals.sent.push(item.sourceId);
    } catch {
      report.reversals.failed.push(item.sourceId);
    }
  }
  report.alert =
    report.accounts.failed > 0 ||
    report.transfers.failed.length > 0 ||
    report.reversals.failed.length > 0;
  return report;
}
