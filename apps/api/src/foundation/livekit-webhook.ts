import { createHash, timingSafeEqual } from 'node:crypto';
import { decodeJwt, errors, jwtVerify } from 'jose';

export interface LiveKitWebhookSigningKey {
  apiKey: string;
  apiSecret: string;
}

export interface VerifiedLiveKitWebhook {
  eventId: string;
  eventType: string;
  payloadDigest: string;
  payload: Record<string, unknown>;
}

const maxBodyBytes = 1024 * 1024;

function namesKey(authorization: string | undefined, apiKey: string): boolean {
  try {
    return decodeJwt(authorization ?? '').iss === apiKey;
  } catch {
    return false;
  }
}

/** Why a callback was refused, in fixed words that are safe to log. */
function refusalReason(
  error: unknown,
  authorization: string | undefined,
  apiKey: string,
): string {
  if (error instanceof errors.JWTClaimValidationFailed)
    return error.claim === 'iss'
      ? 'signed with another API key'
      : 'signature claims not accepted';
  if (error instanceof errors.JWTExpired) return 'signature expired';
  // The signature is checked before the key it names, so compare that here:
  // it only words the log and decides nothing.
  if (error instanceof errors.JWSSignatureVerificationFailed)
    return namesKey(authorization, apiKey)
      ? 'signature does not match the API secret'
      : 'signed with another API key';
  if (error instanceof errors.JOSEError) return 'signature not readable';
  if (error instanceof SyntaxError) return 'body is not JSON';
  return error instanceof Error ? error.message : 'unknown';
}

/**
 * Authenticate the exact received bytes before parsing. LiveKit signs a JWT
 * containing a base64 SHA-256 digest of the request body.
 * This is not a receipt ledger: callers must resolve the configured provider
 * account, deduplicate and persist the event before acknowledging delivery.
 */
export async function verifyLiveKitWebhook(
  rawBody: Buffer,
  authorization: string | undefined,
  signingKey: LiveKitWebhookSigningKey,
): Promise<VerifiedLiveKitWebhook> {
  try {
    if (
      rawBody.length === 0 ||
      rawBody.length > maxBodyBytes ||
      !authorization ||
      authorization.length > 8192 ||
      !signingKey.apiKey ||
      Buffer.byteLength(signingKey.apiSecret) < 32
    ) {
      throw new Error('Invalid webhook input');
    }
    const { payload: claims } = await jwtVerify(
      authorization,
      Buffer.from(signingKey.apiSecret, 'utf8'),
      {
        algorithms: ['HS256'],
        issuer: signingKey.apiKey,
        requiredClaims: ['iss', 'exp'],
        clockTolerance: 5,
      },
    );
    const digest = createHash('sha256').update(rawBody).digest();
    if (typeof claims['sha256'] !== 'string') {
      throw new Error('Missing body digest');
    }
    const expected = Buffer.from(claims['sha256'], 'base64');
    if (
      expected.length !== digest.length ||
      expected.toString('base64') !== claims['sha256'] ||
      !timingSafeEqual(expected, digest)
    ) {
      throw new Error('Invalid body digest');
    }
    const body: unknown = JSON.parse(rawBody.toString('utf8'));
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw new Error('Invalid event');
    }
    const payload = body as Record<string, unknown>;
    const eventId = payload['id'];
    const eventType = payload['event'];
    if (
      typeof eventId !== 'string' ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(eventId) ||
      typeof eventType !== 'string' ||
      !/^[a-z][a-z0-9_]{0,63}$/.test(eventType)
    ) {
      throw new Error('Invalid event identity');
    }
    return {
      eventId,
      eventType,
      payloadDigest: digest.toString('hex'),
      payload,
    };
  } catch (error) {
    // Never expose credentials, signed headers or participant payloads.
    throw new Error(
      `LiveKit webhook verification failed: ${refusalReason(error, authorization, signingKey.apiKey)}`,
    );
  }
}
