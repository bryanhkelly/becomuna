import { z } from 'zod';
import {
  AiProviderError,
  type AiCompletion,
  type AiProvider,
  type AiRequest,
} from './provider.js';

const endpoint = 'https://platform.ai.gloo.com/ai/v2/guarded/responses';
const maxResponseBytes = 128_000;
const identifier = z.string().min(1).max(256).regex(/^\S+$/);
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
});

async function readResponse(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new AiProviderError('invalid_response');
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      const value: unknown = chunk.value;
      if (!(value instanceof Uint8Array)) {
        throw new AiProviderError('invalid_response');
      }
      bytes += value.byteLength;
      if (bytes > maxResponseBytes) {
        throw new AiProviderError('invalid_response');
      }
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

/** Guarded requests only. No automatic alternate provider or model fallback. */
export function createGlooProvider(
  configuration: { apiKey: string; model: string },
  request: typeof fetch = fetch,
): AiProvider {
  const { apiKey, model } = configuration;
  if (
    !apiKey.trim() ||
    /\s/.test(apiKey) ||
    !identifier.safeParse(model).success
  ) {
    throw new Error('AI provider configuration is invalid');
  }
  return {
    name: 'gloo',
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
          signal: AbortSignal.timeout(120_000),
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
        throw new AiProviderError(
          response.status === 429 ? 'rate_limited' : 'unavailable',
        );
      }
      let result: z.infer<typeof responseSchema>;
      try {
        result = responseSchema.parse(await readResponse(response));
      } catch {
        throw new AiProviderError('invalid_response');
      }
      if (result.status !== 'completed') {
        throw new AiProviderError('incomplete');
      }
      const content = result.output
        .filter((item) => item.type === 'message')
        .flatMap((item) => item.content ?? []);
      if (content.some((item) => item.type === 'refusal')) {
        throw new AiProviderError('incomplete');
      }
      const text = content
        .filter((item) => item.type === 'output_text')
        .map((item) => item.text ?? '')
        .join('');
      if (!text.trim()) throw new AiProviderError('incomplete');
      return {
        provider: 'gloo',
        model: result.model,
        reference: result.id,
        text,
      };
    },
  };
}
