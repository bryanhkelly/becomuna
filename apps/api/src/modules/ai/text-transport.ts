import { z } from 'zod';
import {
  AiProviderError,
  type AiCompletion,
  type AiProvider,
  type AiRequest,
} from './provider.js';

/** A model name or provider reference, exactly as the provider wrote it. */
export const providerIdentifier = z.string().min(1).max(256).regex(/^\S+$/);
export const tokenCount = z.number().int().nonnegative();

export interface TextTransportConfiguration {
  provider: string;
  endpoint: string;
  apiKey: string;
  model: string;
  maxResponseBytes?: number;
  timeoutMs?: number;
}

/** What differs between providers: how a request is written and a reply read. */
export interface TextProtocol<Reply> {
  headers: Readonly<Record<string, string>>;
  body(input: Readonly<AiRequest>): unknown;
  replySchema: z.ZodType<Reply>;
  /** Throws an AiProviderError when the reply holds no complete text. */
  read(reply: Reply): Omit<AiCompletion, 'provider'>;
}

export function reportedUsage(
  inputTokens: number,
  outputTokens: number,
  totalTokens = inputTokens + outputTokens,
): NonNullable<AiCompletion['usage']> {
  return { inputTokens, outputTokens, totalTokens, status: 'actual' };
}

async function readReply(response: Response, maxResponseBytes: number) {
  const reader = response.body?.getReader();
  if (!reader) throw new AiProviderError('invalid_response');
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      const value: unknown = chunk.value;
      if (!(value instanceof Uint8Array))
        throw new AiProviderError('invalid_response');
      bytes += value.byteLength;
      if (bytes > maxResponseBytes)
        throw new AiProviderError('invalid_response');
      chunks.push(value);
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(
      Buffer.concat(chunks),
    );
    return JSON.parse(text) as unknown;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/**
 * The one way text leaves for a provider: a single HTTPS request to a fixed
 * address, with no redirect, no retry and no other provider in its place, a
 * time limit, a bounded reply and errors that never repeat what was sent.
 */
export function createTextProvider<Reply>(
  configuration: Readonly<TextTransportConfiguration>,
  protocol: TextProtocol<Reply>,
  request: typeof fetch = fetch,
): AiProvider {
  const { apiKey, model, endpoint, provider } = configuration;
  const maxResponseBytes = configuration.maxResponseBytes ?? 128_000;
  const timeoutMs = configuration.timeoutMs ?? 120_000;
  if (
    !apiKey.trim() ||
    /\s/.test(apiKey) ||
    !providerIdentifier.safeParse(model).success ||
    URL.parse(endpoint)?.protocol !== 'https:' ||
    !Number.isSafeInteger(maxResponseBytes) ||
    maxResponseBytes < 1 ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 120_000
  ) {
    throw new Error('AI provider configuration is invalid');
  }
  return {
    name: provider,
    async complete(input: Readonly<AiRequest>): Promise<AiCompletion> {
      if (
        !input.instructions.trim() ||
        !input.input.trim() ||
        input.instructions.length + input.input.length > 128_000 ||
        !Number.isInteger(input.maxOutputTokens) ||
        input.maxOutputTokens < 1 ||
        input.maxOutputTokens > 12_000
      ) {
        throw new AiProviderError('invalid_request');
      }
      let response: Response;
      try {
        response = await request(endpoint, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
          headers: { ...protocol.headers, 'Content-Type': 'application/json' },
          body: JSON.stringify(protocol.body(input)),
        });
      } catch {
        throw new AiProviderError('unavailable');
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        if (response.status === 401 || response.status === 403)
          throw new AiProviderError('denied');
        throw new AiProviderError(
          response.status === 429 ? 'rate_limited' : 'unavailable',
        );
      }
      let reply: Reply;
      try {
        reply = protocol.replySchema.parse(
          await readReply(response, maxResponseBytes),
        );
      } catch {
        throw new AiProviderError('invalid_response');
      }
      const completion = protocol.read(reply);
      if (!completion.text.trim()) throw new AiProviderError('incomplete');
      return { provider, ...completion };
    },
  };
}
