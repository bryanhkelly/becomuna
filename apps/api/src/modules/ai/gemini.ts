import { z } from 'zod';
import { AiProviderError, type AiProvider } from './provider.js';
import {
  createTextProvider,
  providerIdentifier,
  reportedUsage,
  tokenCount,
} from './text-transport.js';

const replySchema = z.object({
  responseId: providerIdentifier,
  modelVersion: providerIdentifier,
  candidates: z
    .array(
      z.object({
        finishReason: z.string().nullish(),
        content: z
          .object({
            parts: z
              .array(
                z.object({
                  text: z.string().nullish(),
                  thought: z.boolean().nullish(),
                }),
              )
              .nullish(),
          })
          .nullish(),
      }),
    )
    .nullish(),
  promptFeedback: z.object({ blockReason: z.string().nullish() }).nullish(),
  usageMetadata: z
    .object({
      promptTokenCount: tokenCount,
      candidatesTokenCount: tokenCount.nullish(),
      thoughtsTokenCount: tokenCount.nullish(),
      totalTokenCount: tokenCount.nullish(),
    })
    .nullish(),
});

const refusals = new Set([
  'SAFETY',
  'RECITATION',
  'BLOCKLIST',
  'PROHIBITED_CONTENT',
  'SPII',
]);

/** Gemini, through generateContent. It is never a fallback for another provider. */
export function createGeminiProvider(
  configuration: { apiKey: string; model: string },
  request: typeof fetch = fetch,
): AiProvider {
  // The model is part of the address, so it may not hold a path or a query.
  if (!/^[\w.-]+$/.test(configuration.model))
    throw new Error('AI provider configuration is invalid');
  return createTextProvider(
    {
      provider: 'gemini',
      endpoint: `https://generativelanguage.googleapis.com/v1beta/models/${configuration.model}:generateContent`,
      ...configuration,
    },
    {
      headers: { 'x-goog-api-key': configuration.apiKey },
      body: (input) => ({
        systemInstruction: { parts: [{ text: input.instructions }] },
        contents: [{ role: 'user', parts: [{ text: input.input }] }],
        generationConfig: { maxOutputTokens: input.maxOutputTokens },
      }),
      replySchema,
      read(reply) {
        const candidate = reply.candidates?.[0];
        const reason = candidate?.finishReason;
        if (reply.promptFeedback?.blockReason || refusals.has(reason ?? ''))
          throw new AiProviderError('refused');
        if (reason !== 'STOP') throw new AiProviderError('incomplete');
        const usage = reply.usageMetadata;
        return {
          model: reply.modelVersion,
          reference: reply.responseId,
          text: (candidate?.content?.parts ?? [])
            .filter((part) => !part.thought)
            .map((part) => part.text ?? '')
            .join(''),
          ...(usage
            ? {
                usage: reportedUsage(
                  usage.promptTokenCount,
                  (usage.candidatesTokenCount ?? 0) +
                    (usage.thoughtsTokenCount ?? 0),
                  usage.totalTokenCount ?? undefined,
                ),
              }
            : {}),
        };
      },
    },
    request,
  );
}
