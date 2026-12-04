import { createDropboxSignProvider } from './dropbox-sign.js';
import type { SignatureProvider } from './provider.js';

export function loadSignatureProvider(
  environment: NodeJS.ProcessEnv = process.env,
  request: typeof fetch = fetch,
): SignatureProvider | undefined {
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
    throw new Error('Signature provider is unsupported');
  }
  if (!apiKey || !clientId || (mode !== 'true' && mode !== 'false')) {
    throw new Error('Signature provider configuration is incomplete');
  }
  return createDropboxSignProvider(
    { apiKey, clientId, testMode: mode === 'true' },
    request,
  );
}
