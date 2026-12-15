import { z } from 'zod';
import {
  AiProviderError,
  type AiCompletion,
  type AiProvider,
  type AiRequest,
} from './provider.js';

const identifier = z.string().min(1).max(256).regex(/^\S+$/);
const usageSchema = z.object({
  input_tokens: z.number().int().nonnegative(),
  output_tokens: z.number().int().nonnegative(),
  total_tokens: z.number().int().nonnegative(),
});
const responseSchema = z.object({
  id: identifier,
  model: identifier,
  status: z.string(),
  output: z.array(
    z.object({
      type: z.string(),
      content: z
        .array(z.object({ type: z.string(), text: z.string().optional() }))
        .optional(),
    }),
  ),
  usage: usageSchema.optional(),
});

async function readResponse(response: Response, maxResponseBytes: number) {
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

/** Shared strict Responses-protocol transport; provider selection stays external. */
export function createResponsesProvider(
  configuration: {
    provider: 'gloo' | 'openai';
    endpoint: string;
    apiKey: string;
    model: string;
    maxResponseBytes?: number;
    timeoutMs?: number;
  },
  request: typeof fetch = fetch,
): AiProvider {
  const { apiKey, model, endpoint, provider } = configuration;
  const maxResponseBytes = configuration.maxResponseBytes ?? 128_000;
  const timeoutMs = configuration.timeoutMs ?? 120_000;
  if (
    !apiKey.trim() ||
    /\s/.test(apiKey) ||
    !identifier.safeParse(model).success ||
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
          headers: {
            Authorization: 'Bearer ' + apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model,
            instructions: input.instructions,
            input: input.input,
            max_output_tokens: input.maxOutputTokens,
          }),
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
      let result: z.infer<typeof responseSchema>;
      try {
        result = responseSchema.parse(
          await readResponse(response, maxResponseBytes),
        );
      } catch {
        throw new AiProviderError('invalid_response');
      }
      if (result.status !== 'completed')
        throw new AiProviderError('incomplete');
      const content = result.output
        .filter((item) => item.type === 'message')
        .flatMap((item) => item.content ?? []);
      if (content.some((item) => item.type === 'refusal'))
        throw new AiProviderError('incomplete');
      const text = content
        .filter((item) => item.type === 'output_text')
        .map((item) => item.text ?? '')
        .join('');
      if (!text.trim()) throw new AiProviderError('incomplete');
      return {
        provider,
        model: result.model,
        reference: result.id,
        text,
        ...(result.usage
          ? {
              usage: {
                inputTokens: result.usage.input_tokens,
                outputTokens: result.usage.output_tokens,
                totalTokens: result.usage.total_tokens,
                status: 'actual' as const,
              },
            }
          : {}),
      };
    },
  };
}
