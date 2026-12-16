import { createHmac, randomInt } from 'node:crypto';
import { ApiError } from '../../foundation/errors.js';

export type EmailPurpose = 'sign-in' | 'reset';
export type EmailProof = { email: string; challengeId: string; code: string };
export type ChallengeDelivery = {
  from: string;
  key: string;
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

export function deliverCode(
  delivery: ChallengeDelivery,
  purpose: EmailPurpose,
  proof: EmailProof,
) {
  const action =
    purpose === 'reset'
      ? 'reset your Becomuna password'
      : 'sign in to Becomuna';
  // Never await the provider on the public request path or log the message.
  void delivery.provider
    .send({
      from: delivery.from,
      to: proof.email,
      deliveryId: proof.challengeId,
      idempotencyKey: 'account/' + proof.challengeId,
      subject:
        purpose === 'reset'
          ? 'Reset your Becomuna password'
          : 'Your Becomuna sign-in code',
      text:
        'Use ' +
        proof.code +
        ' to ' +
        action +
        '. This code expires in 10 minutes. Never share it. If you did not request it, ignore this email.',
    })
    .then((result) => {
      if (result.state !== 'accepted')
        process.emitWarning('Account email submission was not confirmed.');
    })
    .catch(() => {
      process.emitWarning('Account email submission failed.');
    });
}
