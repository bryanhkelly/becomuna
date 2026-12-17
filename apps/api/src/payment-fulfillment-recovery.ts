import { createDatabase } from './foundation/database.js';
import {
  createProviderPaymentRepository,
  paymentWorkerScope,
  paymentWorkerTarget,
  recoverPaidFulfillment,
} from './modules/commerce/payment-worker.js';

/** One recovery pass: fulfill settled personal purchases whose fulfillment did
 * not complete when the payment was recorded. Safe to repeat. */
async function run() {
  const limit = Number(process.env['PAYMENT_RECOVERY_BATCH_SIZE'] ?? '20');
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error('Invalid payment recovery batch size');
  }
  const database = createDatabase(paymentWorkerTarget(process.env));
  try {
    const result = await recoverPaidFulfillment(
      createProviderPaymentRepository(
        database,
        paymentWorkerScope(process.env),
      ),
      limit,
    );
    process.stdout.write(
      JSON.stringify({
        fulfilled: result.fulfilled.length,
        failed: result.failed,
      }) + '\n',
    );
    if (result.failed.length > 0) process.exitCode = 1;
  } finally {
    await database.close();
  }
}

try {
  await run();
} catch {
  process.stderr.write('Payment fulfillment recovery pass failed.\n');
  process.exitCode = 1;
}
