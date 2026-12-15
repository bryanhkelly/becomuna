import { createResponsesProvider } from './responses-provider.js';
import type { AiProvider } from './provider.js';

/** Independent OpenAI text route. It is never a fallback for another provider. */
export function createOpenAiProvider(
  configuration: { apiKey: string; model: string },
  request: typeof fetch = fetch,
): AiProvider {
  return createResponsesProvider(
    {
      provider: 'openai',
      endpoint: 'https://api.openai.com/v1/responses',
      ...configuration,
    },
    request,
  );
}
