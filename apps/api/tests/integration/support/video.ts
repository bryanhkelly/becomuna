import { createHash } from 'node:crypto';
import { SignJWT } from 'jose';
import { createDatabase } from '../../../src/foundation/database.js';
import type { DisposableDatabase } from './disposable-api.js';

/** The platform's synthetic LiveKit project. Nothing answers at its address. */
export const platformVideo = {
  serverUrl: 'wss://media.test.invalid/',
  apiKey: 'synthetic-livekit-key',
  apiSecret: 'synthetic-livekit-secret-0123456789abcdef',
};

/** The harness makes the API login after the migrations, so it is granted the
 * role here, as an installation does. */
export function grantMediaRole(database: DisposableDatabase) {
  database.admin(
    'GRANT becomuna_api_media TO becomuna_api_runtime WITH INHERIT FALSE, SET TRUE',
  );
}

/** A connection with the role the API does LiveKit work with. */
export function mediaDatabase(database: DisposableDatabase) {
  grantMediaRole(database);
  const url = new URL(database.runtimeUrl);
  return createDatabase({
    connectionString: database.runtimeUrl,
    databaseName: url.pathname.slice(1),
    runtimeRole: decodeURIComponent(url.username),
    appRole: 'becomuna_api_media',
    poolMax: 1,
  });
}

/** LiveKit's signature over an exact callback body. */
export function signCallback(body: Buffer): Promise<string> {
  return new SignJWT({
    sha256: createHash('sha256').update(body).digest('base64'),
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(platformVideo.apiKey)
    .setIssuedAt()
    .setExpirationTime('1m')
    .sign(Buffer.from(platformVideo.apiSecret));
}
