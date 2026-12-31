import { z } from 'zod';
import { AiProviderError, type AiProvider } from './provider.js';
import {
  createTextProvider,
  providerIdentifier,
  reportedUsage,
  tokenCount,
} from './text-transport.js';

const API_VERSION = '2026-10-21';

const replySchema = z.object({
  id: providerIdentifier,
  model: providerIdentifier,
  stop_reason: z.string().nullable(),
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
  usage: z.object({
    input_tokens: tokenCount,
    output_tokens: tokenCount,
    cache_creation_input_tokens: tokenCount.nullish(),
    cache_read_input_tokens: tokenCount.nullish(),
  }),
});

/** Claude, through the Messages API. It is never a fallback for another provider. */
export function createAnthropicProvider(
  configuration: { apiKey: string; model: string },
  request: typeof fetch = fetch,
): AiProvider {
  return createTextProvider(
    {
      provider: 'anthropic',
      endpoint: 'https://api.anthropic.com/v1/messages',
      ...configuration,
    },
    {
      headers: {
        'x-api-key': configuration.apiKey,
        'anthropic-version': API_VERSION,
      },
      body: (input) => ({
        model: configuration.model,
        max_tokens: input.maxOutputTokens,
        system: input.instructions,
        messages: [{ role: 'user', content: input.input }],
      }),
      replySchema,
      read(reply) {
        if (reply.stop_reason === 'refusal')
          throw new AiProviderError('refused');
        if (reply.stop_reason !== 'end_turn')
          throw new AiProviderError('incomplete');
        const { usage } = reply;
        return {
          model: reply.model,
          reference: reply.id,
          text: reply.content
            .filter((block) => block.type === 'text')
            .map((block) => block.text ?? '')
            .join(''),
          usage: reportedUsage(
            usage.input_tokens +
              (usage.cache_creation_input_tokens ?? 0) +
              (usage.cache_read_input_tokens ?? 0),
            usage.output_tokens,
          ),
        };
      },
    },
    request,
  );
}
