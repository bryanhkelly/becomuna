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
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullish(),
        message: z.object({
          content: z.string().nullish(),
          refusal: z.string().nullish(),
        }),
      }),
    )
    .min(1),
  usage: z
    .object({
      prompt_tokens: tokenCount,
      completion_tokens: tokenCount,
      total_tokens: tokenCount.optional(),
    })
    .nullish(),
});

/**
 * Shared Chat Completions protocol, spoken by DeepSeek, Qwen, Kimi and
 * Hugging Face. Only the message text is read; a model's reasoning is not.
 */
export function createChatCompletionsProvider(
  configuration: Readonly<TextTransportConfiguration> & {
    outputLimitField?: 'max_tokens' | 'max_completion_tokens';
  },
  request: typeof fetch = fetch,
): AiProvider {
  const limit = configuration.outputLimitField ?? 'max_tokens';
  return createTextProvider(
    configuration,
    {
      headers: { Authorization: 'Bearer ' + configuration.apiKey },
      body: (input) => ({
        model: configuration.model,
        messages: [
          { role: 'system', content: input.instructions },
          { role: 'user', content: input.input },
        ],
        [limit]: input.maxOutputTokens,
        stream: false,
      }),
      replySchema,
      read(reply) {
        const choice = reply.choices[0];
        if (!choice) throw new AiProviderError('invalid_response');
        if (choice.message.refusal || choice.finish_reason === 'content_filter')
          throw new AiProviderError('refused');
        if (choice.finish_reason !== 'stop')
          throw new AiProviderError('incomplete');
        return {
          model: reply.model,
          reference: reply.id,
          text: choice.message.content ?? '',
          ...(reply.usage
            ? {
                usage: reportedUsage(
                  reply.usage.prompt_tokens,
                  reply.usage.completion_tokens,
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
