import { sha256 } from '../../foundation/semantic-identity.js';

import { speechProfile } from '../../foundation/speech-profile.js';

export { speechProfile } from '../../foundation/speech-profile.js';

export interface SpeechRequest {
  operationKey: string;
  specDigest: string;
  profile: typeof speechProfile;
  control: 'exact_text';
  segmentId: string;
  text: string;
  language: 'en-US';
}

export interface SpeechArtifact {
  operationKey: string;
  specDigest: string;
  segmentId: string;
  provider: string;
  adapterRevision: string;
  configurationRevision: string;
  model: string;
  voice: string;
  mime: 'audio/wav';
  profile: typeof speechProfile;
  bytes: Buffer;
  digest: string;
  durationMs: number;
  synthetic: true;
  semanticVerification: 'required';
}

/** Transport only. A durable reservation and trusted authorization must precede
 * invocation. A transport response does not establish canonical import or
 * fidelity. There is deliberately no fallback, automatic retry or activation.
 */
export interface SpeechProvider {
  readonly name: string;
  readonly destination: string;
  synthesize(input: Readonly<SpeechRequest>): Promise<SpeechArtifact>;
}

export class SpeechProviderError extends Error {
  constructor(
    readonly code:
      | 'invalid_request'
      | 'uncertain_submission'
      | 'rate_limited'
      | 'invalid_response'
      | 'unavailable',
    readonly chargeUncertain: boolean,
  ) {
    super('Speech provider: ' + code);
    this.name = 'SpeechProviderError';
  }
}

const maxBytes = 8 * 1024 * 1024;

export function validateSpeechRequest(input: Readonly<SpeechRequest>): void {
  if (
    input.profile !== speechProfile ||
    input.control !== 'exact_text' ||
    input.language !== 'en-US' ||
    !/^[a-f0-9]{64}$/.test(input.specDigest) ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(input.operationKey) ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(input.segmentId) ||
    typeof input.text !== 'string' ||
    !input.text.trim() ||
    input.text.length > 2000 ||
    Array.from(input.text).some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 && code !== 9 && code !== 10 && code !== 13;
    })
  ) {
    throw new SpeechProviderError('invalid_request', false);
  }
}

/** Inspect actual RIFF bytes, not vendor MIME claims. No semantic assertion. */
export function inspectSpeechWave(bytes: Buffer): number {
  const invalid = () => new SpeechProviderError('invalid_response', true);
  if (
    bytes.length < 44 ||
    bytes.length > maxBytes ||
    bytes.toString('latin1', 0, 4) !== 'RIFF' ||
    bytes.readUInt32LE(4) !== bytes.length - 8 ||
    bytes.toString('latin1', 8, 12) !== 'WAVE'
  ) {
    throw invalid();
  }
  let formatSeen = false;
  let dataSize = 0;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const kind = bytes.toString('latin1', offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = start + size;
    if (end + (size % 2) > bytes.length) throw invalid();
    if (kind === 'fmt ') {
      if (
        formatSeen ||
        size < 16 ||
        bytes.readUInt16LE(start) !== 1 ||
        bytes.readUInt16LE(start + 2) !== 1 ||
        bytes.readUInt32LE(start + 4) !== 24000 ||
        bytes.readUInt32LE(start + 8) !== 48000 ||
        bytes.readUInt16LE(start + 12) !== 2 ||
        bytes.readUInt16LE(start + 14) !== 16
      ) {
        throw invalid();
      }
      formatSeen = true;
    } else if (kind === 'data') {
      if (!formatSeen || dataSize || size === 0 || size % 2) throw invalid();
      dataSize = size;
    }
    offset = end + (size % 2);
  }
  if (!formatSeen || !dataSize || offset !== bytes.length) throw invalid();
  const durationMs = (dataSize / 48000) * 1000;
  if (durationMs > 120000) throw invalid();
  return durationMs;
}

export async function readSpeechResponse(
  provider: {
    name: string;
    adapterRevision: string;
    configurationRevision: string;
    model: string;
    voice: string;
  },
  input: Readonly<SpeechRequest>,
  request: typeof fetch,
  destination: string,
  options: RequestInit,
): Promise<SpeechArtifact> {
  let response: Response;
  try {
    response = await request(destination, {
      ...options,
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(120000),
    });
  } catch {
    throw new SpeechProviderError('uncertain_submission', true);
  }
  if (!response.ok || response.redirected) {
    await response.body?.cancel().catch(() => {});
    throw new SpeechProviderError(
      response.status === 429 ? 'rate_limited' : 'unavailable',
      true,
    );
  }
  const reader = response.body?.getReader();
  if (!reader) throw new SpeechProviderError('invalid_response', true);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      const value: unknown = next.value;
      if (!(value instanceof Uint8Array)) {
        throw new SpeechProviderError('invalid_response', true);
      }
      size += value.byteLength;
      if (size > maxBytes) {
        throw new SpeechProviderError('invalid_response', true);
      }
      chunks.push(value);
    }
    const bytes = Buffer.concat(chunks);
    const durationMs = inspectSpeechWave(bytes);
    return {
      operationKey: input.operationKey,
      specDigest: input.specDigest,
      segmentId: input.segmentId,
      provider: provider.name,
      adapterRevision: provider.adapterRevision,
      configurationRevision: provider.configurationRevision,
      model: provider.model,
      voice: provider.voice,
      mime: 'audio/wav',
      profile: speechProfile,
      bytes,
      digest: sha256(bytes),
      durationMs,
      synthetic: true,
      semanticVerification: 'required',
    };
  } catch (error) {
    if (error instanceof SpeechProviderError) throw error;
    throw new SpeechProviderError('invalid_response', true);
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
