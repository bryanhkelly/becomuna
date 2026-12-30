import { createHmac, randomInt } from 'node:crypto';
import { ApiError } from '../../foundation/errors.js';
import type { ChallengeDelivery } from '../../foundation/email-delivery.js';

export type EmailPurpose =
  | 'sign-in'
  | 'reset'
  | 'site-signup'
  | 'account-signup'
  | 'two-step'
  | 'email-change';
export type EmailProof = { email: string; challengeId: string; code: string };

/** "ada@example.org" becomes "a••@example.org": enough to recognize, not
 * enough to harvest. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '••';
  return email.slice(0, 1) + '••@' + email.slice(at + 1);
}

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

function codeWording(purpose: EmailPurpose): {
  action: string;
  subject: string;
} {
  switch (purpose) {
    case 'reset':
      return {
        action: 'reset your Becomuna password',
        subject: 'Reset your Becomuna password',
      };
    case 'site-signup':
      return {
        action: 'confirm your email and create your Becomuna site',
        subject: 'Your code to create your Becomuna site',
      };
    case 'account-signup':
      return {
        action: 'confirm your email and create your Becomuna account',
        subject: 'Your code to create your Becomuna account',
      };
    case 'two-step':
      return {
        action: 'finish signing in to Becomuna (two-step verification)',
        subject: 'Your Becomuna two-step verification code',
      };
    case 'email-change':
      return {
        action: 'confirm this address as your Becomuna sign-in email',
        subject: 'Confirm your new Becomuna sign-in email',
      };
    default:
      return {
        action: 'sign in to Becomuna',
        subject: 'Your Becomuna sign-in code',
      };
  }
}

function track(settled: Promise<void>): Promise<void> {
  pendingDeliveries.add(settled);
  void settled.then(() => pendingDeliveries.delete(settled));
  return settled;
}

export function deliverCode(
  delivery: ChallengeDelivery,
  purpose: EmailPurpose,
  proof: EmailProof,
): Promise<void> {
  const { action, subject } = codeWording(purpose);
  const challengeId = proof.challengeId;
  // Never await the provider on the public request path or log the message.
  const settled = delivery.provider
    .send({
      from: delivery.from,
      to: proof.email,
      deliveryId: proof.challengeId,
      idempotencyKey: 'account/' + proof.challengeId,
      subject,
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
  return track(settled);
}

export type SecurityNotice =
  | 'password-changed'
  | 'email-changed'
  | 'two-step-enabled'
  | 'two-step-disabled'
  | 'closure-requested';

/**
 * Tells the account holder about a security change they did not need a code
 * for, so a change made by someone else is noticed. Sent like a code: never
 * awaited on the request path, never logged with the address.
 */
export function deliverSecurityNotice(
  delivery: ChallengeDelivery,
  notice: SecurityNotice,
  to: string,
  noticeId: string,
): Promise<void> {
  const { subject, text } = noticeWording(notice);
  const settled = delivery.provider
    .send({
      from: delivery.from,
      to,
      deliveryId: noticeId,
      idempotencyKey: 'account-notice/' + noticeId,
      subject,
      text:
        text +
        ' If you did not make this change, reset your password and contact your administrator.',
    })
    .then(
      (result) => {
        reportNotice(delivery, { noticeId, notice, state: result.state });
      },
      () => {
        reportNotice(delivery, { noticeId, notice, state: 'failed' });
      },
    )
    .catch(() => {
      // A failing logger must not surface as an unhandled rejection.
    });
  return track(settled);
}

/**
 * Tells a parent that a child or teenager named them. It holds no link or
 * code: the parent signs in with this address to decide.
 */
export function deliverGuardianRequest(
  delivery: ChallengeDelivery,
  request: { id: string; to: string; givenName: string; hasAccount: boolean },
): Promise<void> {
  const { id, to, givenName, hasAccount } = request;
  const settled = delivery.provider
    .send({
      from: delivery.from,
      to,
      deliveryId: id,
      idempotencyKey: 'guardian-request/' + id,
      subject: `${givenName} needs your approval on Becomuna`,
      text:
        (hasAccount
          ? `${givenName} created a Becomuna account and named you as their parent or guardian. They cannot join a program until you approve it.`
          : `${givenName} would like a Becomuna account and named you as their parent or guardian. Nothing opens until you approve. If you do nothing, we delete the request in 14 days.`) +
        ' To decide, go to Becomuna, sign in or create a family account with this email address, and open My Family. If you do not know this person, ignore this email.',
    })
    .then(
      (result) =>
        reportGuardianRequest(delivery, { requestId: id, state: result.state }),
      () => reportGuardianRequest(delivery, { requestId: id, state: 'failed' }),
    )
    .catch(() => {
      // A failing logger must not surface as an unhandled rejection.
    });
  return track(settled);
}

function reportGuardianRequest(
  delivery: ChallengeDelivery,
  details: { requestId: string; state: string },
) {
  if (details.state === 'accepted')
    delivery.log?.info(details, 'Guardian request accepted by the provider.');
  else if (delivery.log)
    delivery.log.warn(
      details,
      'Guardian request was not accepted by the provider.',
    );
  else process.emitWarning('Guardian request submission was not confirmed.');
}

function reportNotice(
  delivery: ChallengeDelivery,
  details: { noticeId: string; notice: SecurityNotice; state: string },
) {
  if (details.state === 'accepted') {
    delivery.log?.info(details, 'Account notice accepted by the provider.');
  } else if (delivery.log) {
    delivery.log.warn(
      details,
      'Account notice was not accepted by the provider.',
    );
  } else {
    process.emitWarning('Account notice submission was not confirmed.');
  }
}

function noticeWording(notice: SecurityNotice): {
  subject: string;
  text: string;
} {
  switch (notice) {
    case 'password-changed':
      return {
        subject: 'Your Becomuna password was changed',
        text: 'The password for your Becomuna account was just changed.',
      };
    case 'email-changed':
      return {
        subject: 'Your Becomuna sign-in email was changed',
        text: 'Your Becomuna account no longer signs in with this email address; a different address was just confirmed.',
      };
    case 'two-step-enabled':
      return {
        subject: 'Two-step verification is on for your Becomuna account',
        text: 'Signing in to your Becomuna account with your password now also needs a code sent to this address.',
      };
    case 'two-step-disabled':
      return {
        subject: 'Two-step verification is off for your Becomuna account',
        text: 'Signing in to your Becomuna account with your password no longer needs a code sent to this address.',
      };
    case 'closure-requested':
      return {
        subject: 'Your Becomuna account is scheduled to close',
        text: 'Closing your Becomuna account was requested. It is scheduled 30 days from now; until then you can sign in and cancel it in Settings.',
      };
  }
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
