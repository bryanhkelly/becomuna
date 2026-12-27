import { uuidPattern } from '../../foundation/http.js';
import type {
  EmailMessage,
  EmailProvider,
  EmailSubmission,
} from './email-provider.js';
import { classifyProviderFailure } from './policy.js';

function unconfirmed(): EmailSubmission {
  return {
    state: 'unconfirmed',
    provider: 'resend',
    retryable: true,
    stopBatch: true,
  };
}

function validHeader(value: string): boolean {
  return value.trim().length > 0 && !/[\r\n]/.test(value);
}

function validDestination(value: string): boolean {
  if (
    value.length > 254 ||
    !/^[A-Za-z0-9.!#$%&'*+/=?^_{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(
      value,
    )
  ) {
    return false;
  }
  return !value.toLowerCase().endsWith('.demo');
}

/** One attempt only. Retry, consent and durable receipts belong to the owner. */
export function createResendProvider(
  apiKey: string,
  request: typeof fetch = fetch,
): EmailProvider {
  if (!apiKey.trim() || /\s/.test(apiKey)) {
    throw new Error('Email provider configuration is invalid');
  }

  return {
    name: 'resend',
    async send(message: Readonly<EmailMessage>): Promise<EmailSubmission> {
      if (
        !validHeader(message.from) ||
        !validDestination(message.to) ||
        !validHeader(message.subject) ||
        !message.text.trim() ||
        !uuidPattern.test(message.deliveryId) ||
        !/^[A-Za-z0-9._:/-]{8,128}$/.test(message.idempotencyKey) ||
        Object.entries(message.headers ?? {}).some(
          ([name, value]) =>
            !/^[A-Za-z][A-Za-z0-9-]{0,63}$/.test(name) || !validHeader(value),
        ) ||
        (message.attachments ?? []).some(
          (file) =>
            !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(file.filename) ||
            !validHeader(file.contentType),
        )
      ) {
        throw new Error('Email submission is invalid');
      }
      try {
        const response = await request('https://api.resend.com/emails', {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(30_000),
          headers: {
            Authorization: 'Bearer ' + apiKey,
            'Content-Type': 'application/json',
            'Idempotency-Key': message.idempotencyKey,
          },
          body: JSON.stringify({
            from: message.from,
            to: [message.to],
            subject: message.subject,
            text: message.text,
            tags: [{ name: 'becomuna_delivery_id', value: message.deliveryId }],
            ...(message.html !== undefined ? { html: message.html } : {}),
            ...(message.headers ? { headers: message.headers } : {}),
            ...(message.attachments?.length
              ? {
                  attachments: message.attachments.map((file) => ({
                    filename: file.filename,
                    content_type: file.contentType,
                    content: Buffer.from(file.content, 'utf8').toString(
                      'base64',
                    ),
                  })),
                }
              : {}),
          }),
        });
        if (!response.ok) {
          const failure = classifyProviderFailure(response.status);
          await response.body?.cancel().catch(() => {});
          return {
            state: failure.outcomeUnconfirmed ? 'unconfirmed' : 'rejected',
            provider: 'resend',
            retryable: failure.retryable,
            stopBatch: failure.stopBatch,
          };
        }
        const body: unknown = await response.json();
        if (
          typeof body !== 'object' ||
          body === null ||
          !('id' in body) ||
          typeof body.id !== 'string' ||
          !/^[A-Za-z0-9_-]{1,128}$/.test(body.id)
        ) {
          return unconfirmed();
        }
        return { state: 'accepted', provider: 'resend', reference: body.id };
      } catch {
        // Network failure, timeout or an unreadable receipt may follow acceptance.
        // Never retry automatically or expose raw provider errors.
        return unconfirmed();
      }
    },
  };
}
