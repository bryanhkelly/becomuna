import {
  createR2Storage,
  type FileStorage,
  type R2Credentials,
} from './storage.js';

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
  environment: NodeJS.ProcessEnv = process.env,
): FileStorage | undefined {
  const selected = environment['FILE_STORAGE_PROVIDER']?.trim();
  if (selected !== undefined && selected !== 'r2') {
    throw new Error('Private storage provider is unsupported');
  }
  const values = requiredKeys.map((key) => environment[key]);
  const token = environment['R2_SESSION_TOKEN'];
  if (
    selected === undefined &&
    values.every((value) => value === undefined) &&
    token === undefined
  ) {
    return undefined;
  }
  const [accountId, bucket, accessKeyId, secretAccessKey, namespace] = values;
  if (
    !accountId ||
    !bucket ||
    !accessKeyId ||
    !secretAccessKey ||
    !namespace ||
    token === ''
  ) {
    throw new Error('Private storage configuration is incomplete');
  }
  const config: R2Credentials = {
    accountId,
    bucket,
    accessKeyId,
    secretAccessKey,
    namespace,
    ...(token ? { sessionToken: token } : {}),
  };
  return createR2Storage(config);
}
