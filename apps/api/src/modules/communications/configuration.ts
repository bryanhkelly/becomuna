import type { EmailProvider } from './email-provider.js';
import { createResendProvider } from './resend.js';
import {
  filledSettings,
  IncompleteServiceSettings,
  ServiceSettingsError,
} from '../../foundation/service-settings.js';

/** Missing configuration never substitutes a synthetic successful transport. */
export function loadEmailProvider(
  settings: NodeJS.ProcessEnv = process.env,
  request: typeof fetch = fetch,
): EmailProvider | undefined {
  const environment = filledSettings(settings);
  const selected = environment['EMAIL_PROVIDER']?.trim();
  const key = environment['RESEND_API_KEY'];
  if (selected === undefined && key === undefined) return undefined;
  if ((selected ?? 'resend') !== 'resend') {
    throw new ServiceSettingsError(
      'Email provider is unsupported: EMAIL_PROVIDER must be resend',
    );
  }
  if (!key) {
    throw new IncompleteServiceSettings('Email provider', ['RESEND_API_KEY']);
  }
  return createResendProvider(key, request);
}
