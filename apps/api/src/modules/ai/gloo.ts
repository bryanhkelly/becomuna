import { createResponsesProvider } from './responses-provider.js';
import type { AiProvider } from './provider.js';

/** Guarded requests only. No automatic alternate provider or model fallback. */
export function createGlooProvider(
  configuration: { apiKey: string; model: string },
  request: typeof fetch = fetch,
): AiProvider {
  return createResponsesProvider(
    {
      provider: 'gloo',
      endpoint: 'https://platform.ai.gloo.com/ai/v2/guarded/responses',
      ...configuration,
    },
    request,
  );
}
