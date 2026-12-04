import type { EmailDeliveryEvent } from './email-provider.js';
import { readResendWebhook } from './resend-webhook.js';

export interface CampaignReceiptRepository {
  recordReceipt(event: EmailDeliveryEvent): Promise<boolean>;
}

/** No persistence is attempted until the exact provider bytes authenticate.
 * A false decision means the receipt did not match durable dispatch evidence.
 */
export async function reconcileResendReceipt(
  repository: CampaignReceiptRepository,
  body: Uint8Array,
  headers: Headers,
  secret: string,
  now = Date.now(),
): Promise<'recorded' | 'unmatched' | 'ignored'> {
  const event = readResendWebhook(body, headers, secret, now);
  if (!event) return 'ignored';
  return (await repository.recordReceipt(event)) ? 'recorded' : 'unmatched';
}
