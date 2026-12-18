import { createDatabase } from './foundation/database.js';
import { loadPaymentProvider } from './modules/commerce/payment-configuration.js';
import {
  paymentWorkerScope,
  paymentWorkerTarget,
} from './modules/commerce/payment-worker.js';
import {
  createSellerPayoutRepository,
  runSellerPayouts,
} from './modules/commerce/seller-payouts.js';

/** Scheduled seller payout pass (daily is enough). Transfers each seller's
 * net share of sales settled at least PAYMENT_PAYOUT_HOLD_HOURS ago (default
 * 168, seven days) and reverses the seller share of later refunds. Exit code
 * 2 means an item failed and will be retried by the next pass; 1 means the
 * pass failed. */
async function run() {
  const hold = Number(process.env['PAYMENT_PAYOUT_HOLD_HOURS'] ?? '168');
  if (!Number.isInteger(hold) || hold < 0 || hold > 24 * 90) {
    throw new Error('Invalid payout hold');
  }
  const provider = loadPaymentProvider(process.env);
  if (!provider?.payouts) throw new Error('Seller payouts are not configured');
  const scope = paymentWorkerScope(process.env);
  if (scope.account !== provider.payouts.account) {
    throw new Error('Seller payouts are not configured');
  }
  const database = createDatabase(paymentWorkerTarget(process.env));
  try {
    const report = await runSellerPayouts(
      createSellerPayoutRepository(database, scope),
      provider.payouts,
      { holdHours: hold },
    );
    process.stdout.write(JSON.stringify(report) + '\n');
    if (report.alert) process.exitCode = 2;
  } finally {
    await database.close();
  }
}

if (process.argv[1]?.endsWith('payment-payouts.js')) {
  try {
    await run();
  } catch {
    process.stderr.write('Seller payout pass failed.\n');
    process.exitCode = 1;
  }
}
