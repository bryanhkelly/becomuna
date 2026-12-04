import type { EmailProvider } from './email-provider.js';
import { createResendProvider } from './resend.js';

/** Missing configuration never substitutes a synthetic successful transport. */
export function loadEmailProvider(
  environment: NodeJS.ProcessEnv = process.env,
  request: typeof fetch = fetch,
): EmailProvider | undefined {
  const selected = environment['EMAIL_PROVIDER']?.trim();
  const key = environment['RESEND_API_KEY'];
  if (selected === undefined && key === undefined) return undefined;
  if ((selected ?? 'resend') !== 'resend') {
    throw new Error('Email provider is unsupported');
  }
  if (!key?.trim()) {
    throw new Error('Email provider configuration is incomplete');
  }
  return createResendProvider(key, request);
}
