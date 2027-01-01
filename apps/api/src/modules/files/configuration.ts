import {
  createR2Storage,
  type FileStorage,
  type R2Credentials,
} from './storage.js';
import {
  filledSettings,
  requiredSettings,
  ServiceSettingsError,
} from '../../foundation/service-settings.js';

const requiredKeys = [
  'R2_ACCOUNT_ID',
  'R2_BUCKET',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_NAMESPACE',
] as const;

/**
 * A wholly absent provider is allowed for contract generation and development.
 * A partial configuration is an error, never an implicit synthetic provider.
 */
export function loadFileStorage(
  settings: NodeJS.ProcessEnv = process.env,
): FileStorage | undefined {
  const environment = filledSettings(settings);
  const selected = environment['FILE_STORAGE_PROVIDER']?.trim();
  if (selected !== undefined && selected !== 'r2') {
    throw new ServiceSettingsError(
      'Private storage provider is unsupported: FILE_STORAGE_PROVIDER',
    );
  }
  const token = environment['R2_SESSION_TOKEN'];
  if (
    selected === undefined &&
    requiredKeys.every((key) => environment[key] === undefined) &&
    token === undefined
  ) {
    return undefined;
  }
  const values = requiredSettings('Private storage', environment, requiredKeys);
  const config: R2Credentials = {
    accountId: values.R2_ACCOUNT_ID,
    bucket: values.R2_BUCKET,
    accessKeyId: values.R2_ACCESS_KEY_ID,
    secretAccessKey: values.R2_SECRET_ACCESS_KEY,
    namespace: values.R2_NAMESPACE,
    ...(token ? { sessionToken: token } : {}),
  };
  return createR2Storage(config);
}
