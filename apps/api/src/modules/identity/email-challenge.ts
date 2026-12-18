import { createHmac, randomInt } from 'node:crypto';
import { ApiError } from '../../foundation/errors.js';

export type EmailPurpose = 'sign-in' | 'reset' | 'site-signup';
export type EmailProof = { email: string; challengeId: string; code: string };
export type DeliveryLog = {
  info(details: object, message: string): void;
  warn(details: object, message: string): void;
};
export type ChallengeDelivery = {
  from: string;
  key: string;
  /** Records each submission outcome by challenge id; never the address or code. */
  log?: DeliveryLog;
  provider: {
    send(message: {
      from: string;
      to: string;
      deliveryId: string;
      idempotencyKey: string;
      subject: string;
      text: string;
    }): Promise<{ state: string }>;
  };
};

export function requireDelivery(delivery: ChallengeDelivery | undefined) {
  if (!delivery)
    throw new ApiError(
      503,
      'unavailable',
      'Email codes are unavailable. Try again later or contact your administrator.',
    );
  return delivery;
}

export function challengeMac(
  key: string,
  purpose: EmailPurpose,
  proof: EmailProof,
) {
  return createHmac('sha256', key)
    .update(
      JSON.stringify([purpose, proof.email, proof.challengeId, proof.code]),
    )
    .digest('hex');
}

export function createCode() {
  return randomInt(100_000_000).toString().padStart(8, '0');
}

// Submissions still in flight. Shutdown waits for them so a deploy or restart
// cannot silently drop a code the person was just told to expect.
const pendingDeliveries = new Set<Promise<void>>();

function reportDelivery(
  delivery: ChallengeDelivery,
  details: { challengeId: string; purpose: EmailPurpose; state: string },
) {
  if (details.state === 'accepted') {
    delivery.log?.info(details, 'Account email accepted by the provider.');
    return;
  }
  if (delivery.log) {
    delivery.log.warn(
      details,
      'Account email was not accepted by the provider.',
    );
  } else {
    process.emitWarning('Account email submission was not confirmed.');
  }
}

export function deliverCode(
  delivery: ChallengeDelivery,
  purpose: EmailPurpose,
  proof: EmailProof,
): Promise<void> {
  const action =
    purpose === 'reset'
      ? 'reset your Becomuna password'
      : purpose === 'site-signup'
        ? 'confirm your email and create your Becomuna site'
        : 'sign in to Becomuna';
  const challengeId = proof.challengeId;
  // Never await the provider on the public request path or log the message.
  const settled = delivery.provider
    .send({
      from: delivery.from,
      to: proof.email,
      deliveryId: proof.challengeId,
      idempotencyKey: 'account/' + proof.challengeId,
      subject:
        purpose === 'reset'
          ? 'Reset your Becomuna password'
          : purpose === 'site-signup'
            ? 'Your code to create your Becomuna site'
            : 'Your Becomuna sign-in code',
      text:
        'Use ' +
        proof.code +
        ' to ' +
        action +
        '. This code expires in 10 minutes. Never share it. If you did not request it, ignore this email.',
    })
    .then(
      (result) => {
        reportDelivery(delivery, { challengeId, purpose, state: result.state });
      },
      () => {
        reportDelivery(delivery, { challengeId, purpose, state: 'failed' });
      },
    )
    .catch(() => {
      // A failing logger must not surface as an unhandled rejection.
    });
  pendingDeliveries.add(settled);
  void settled.then(() => pendingDeliveries.delete(settled));
  return settled;
}

/**
 * Waits up to timeoutMs for account emails still being submitted. Returns how
 * many were still pending when it stopped waiting.
 */
export async function settleAccountEmails(timeoutMs = 10_000): Promise<number> {
  if (pendingDeliveries.size === 0) return 0;
  let timer: NodeJS.Timeout | undefined;
  const timedOut = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, timeoutMs);
  });
  await Promise.race([Promise.all([...pendingDeliveries]), timedOut]);
  clearTimeout(timer);
  return pendingDeliveries.size;
}
