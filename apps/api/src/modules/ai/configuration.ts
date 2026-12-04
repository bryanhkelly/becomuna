import { createGlooProvider } from './gloo.js';
import type { AiProvider } from './provider.js';

export function loadAiProvider(
  environment: NodeJS.ProcessEnv = process.env,
  request: typeof fetch = fetch,
): AiProvider | undefined {
  const selected = environment['AI_PROVIDER']?.trim();
  const apiKey = environment['GLOO_API_KEY'];
  const model = environment['GLOO_MODEL'];
  if (selected === undefined && apiKey === undefined && model === undefined) {
    return undefined;
  }
  if ((selected ?? 'gloo') !== 'gloo') {
    throw new Error('AI provider is unsupported');
  }
  if (!apiKey || !model) {
    throw new Error('AI provider configuration is incomplete');
  }
  return createGlooProvider({ apiKey, model }, request);
}
