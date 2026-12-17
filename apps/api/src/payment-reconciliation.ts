import { createDatabase } from './foundation/database.js';
import { loadPaymentProvider } from './modules/commerce/payment-configuration.js';
import {
  createProviderPaymentRepository,
  paymentWorkerScope,
  paymentWorkerTarget,
  reconcileProviderPayments,
  type ReconciliationReport,
} from './modules/commerce/payment-worker.js';

/** Daily (or more frequent) reconciliation pass. Records provider payments
 * whose webhook was lost, retries fulfillment and reports finance conditions.
 * Exit code 2 means an alert needs a person; 1 means the pass failed. When
 * PAYMENT_ALERT_WEBHOOK_URL is set, an alert summary (counts and provider
 * references only, no personal data) is posted there. */
async function run() {
  const hours = Number(process.env['PAYMENT_RECONCILIATION_HOURS'] ?? '72');
  if (!Number.isInteger(hours) || hours < 1 || hours > 24 * 30) {
    throw new Error('Invalid reconciliation window');
  }
  const provider = loadPaymentProvider(process.env);
  if (!provider) throw new Error('Payment provider is not configured');
  const scope = paymentWorkerScope(process.env);
  const database = createDatabase(paymentWorkerTarget(process.env));
  try {
    const report = await reconcileProviderPayments(
      {
        repository: createProviderPaymentRepository(database, scope),
        provider,
        account: scope.account,
      },
      { sinceSeconds: Math.floor(Date.now() / 1000) - hours * 3600 },
    );
    process.stdout.write(JSON.stringify(report) + '\n');
    if (report.alert) {
      process.exitCode = 2;
      await notify(scope.account, report);
    }
  } finally {
    await database.close();
  }
}

export function alertText(account: string, report: ReconciliationReport) {
  const lines = [
    `Becomuna payment reconciliation needs attention (${account}).`,
  ];
  if (report.recovered.length)
    lines.push(
      `Recorded ${report.recovered.length} payment(s) whose webhook was missed.`,
    );
  for (const item of report.unresolved)
    lines.push(
      `Provider payment ${item.reference} not recorded: ${item.outcome}.`,
    );
  if (report.fulfillment.failed.length)
    lines.push(
      `${report.fulfillment.failed.length} paid order(s) still not fulfilled.`,
    );
  for (const signal of report.signals)
    lines.push(
      `${signal.signal}: ${signal.count}` +
        (signal.oldestAt ? ` (oldest ${signal.oldestAt})` : ''),
    );
  return lines.join('\n');
}

async function notify(account: string, report: ReconciliationReport) {
  const target = process.env['PAYMENT_ALERT_WEBHOOK_URL'];
  if (!target) return;
  const url = new URL(target);
  if (url.protocol !== 'https:' || url.username || url.password) {
    process.stderr.write('Payment alert webhook must be an https URL.\n');
    return;
  }
  try {
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: alertText(account, report) }),
    });
    if (!response.ok) process.stderr.write('Payment alert was not accepted.\n');
  } catch {
    process.stderr.write('Payment alert could not be sent.\n');
  }
}

if (process.argv[1]?.endsWith('payment-reconciliation.js')) {
  try {
    await run();
  } catch {
    process.stderr.write('Payment reconciliation pass failed.\n');
    process.exitCode = 1;
  }
}
