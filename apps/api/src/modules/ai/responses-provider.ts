import { z } from 'zod';
import { AiProviderError, type AiProvider } from './provider.js';
import {
  createTextProvider,
  providerIdentifier,
  reportedUsage,
  tokenCount,
  type TextTransportConfiguration,
} from './text-transport.js';

const replySchema = z.object({
  id: providerIdentifier,
  model: providerIdentifier,
  status: z.string(),
  output: z.array(
    z.object({
      type: z.string(),
      content: z
        .array(z.object({ type: z.string(), text: z.string().optional() }))
        .optional(),
    }),
  ),
  usage: z
    .object({
      input_tokens: tokenCount,
      output_tokens: tokenCount,
      total_tokens: tokenCount,
    })
    .optional(),
});

/** Shared strict Responses protocol; provider selection stays external. */
export function createResponsesProvider(
  configuration: Readonly<TextTransportConfiguration>,
  request: typeof fetch = fetch,
): AiProvider {
  return createTextProvider(
    configuration,
    {
      headers: { Authorization: 'Bearer ' + configuration.apiKey },
      body: (input) => ({
        model: configuration.model,
        instructions: input.instructions,
        input: input.input,
        max_output_tokens: input.maxOutputTokens,
      }),
      replySchema,
      read(reply) {
        if (reply.status !== 'completed')
          throw new AiProviderError('incomplete');
        const content = reply.output
          .filter((item) => item.type === 'message')
          .flatMap((item) => item.content ?? []);
        if (content.some((item) => item.type === 'refusal'))
          throw new AiProviderError('refused');
        return {
          model: reply.model,
          reference: reply.id,
          text: content
            .filter((item) => item.type === 'output_text')
            .map((item) => item.text ?? '')
            .join(''),
          ...(reply.usage
            ? {
                usage: reportedUsage(
                  reply.usage.input_tokens,
                  reply.usage.output_tokens,
                  reply.usage.total_tokens,
                ),
              }
            : {}),
        };
      },
    },
    request,
  );
}
