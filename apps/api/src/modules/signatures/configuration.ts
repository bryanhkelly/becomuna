import { createDropboxSignProvider } from './dropbox-sign.js';
import type { SignatureProvider } from './provider.js';
import {
  filledSettings,
  requiredSettings,
  ServiceSettingsError,
} from '../../foundation/service-settings.js';

export function loadSignatureProvider(
  settings: NodeJS.ProcessEnv = process.env,
  request: typeof fetch = fetch,
): SignatureProvider | undefined {
  const environment = filledSettings(settings);
  const selected = environment['SIGNATURE_PROVIDER']?.trim();
  const apiKey = environment['DROPBOX_SIGN_API_KEY'];
  const clientId = environment['DROPBOX_SIGN_CLIENT_ID'];
  const mode = environment['DROPBOX_SIGN_TEST_MODE'];
  if (
    selected === undefined &&
    apiKey === undefined &&
    clientId === undefined &&
    mode === undefined
  ) {
    return undefined;
  }
  if ((selected ?? 'dropbox_sign') !== 'dropbox_sign') {
    throw new ServiceSettingsError(
      'Signature provider is unsupported: SIGNATURE_PROVIDER must be dropbox_sign',
    );
  }
  const required = requiredSettings('Signature provider', environment, [
    'DROPBOX_SIGN_API_KEY',
    'DROPBOX_SIGN_CLIENT_ID',
    'DROPBOX_SIGN_TEST_MODE',
  ]);
  if (mode !== 'true' && mode !== 'false') {
    throw new ServiceSettingsError(
      'Signature provider configuration is incomplete: DROPBOX_SIGN_TEST_MODE must be true or false',
    );
  }
  return createDropboxSignProvider(
    {
      apiKey: required.DROPBOX_SIGN_API_KEY,
      clientId: required.DROPBOX_SIGN_CLIENT_ID,
      testMode: mode === 'true',
    },
    request,
  );
}
