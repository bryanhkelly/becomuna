import { createGlooProvider } from './gloo.js';
import { createOpenAiProvider } from './openai.js';
import type { AiProvider } from './provider.js';

export function loadAiProvider(
  environment: NodeJS.ProcessEnv = process.env,
  request: typeof fetch = fetch,
): AiProvider | undefined {
  const selected = environment['AI_PROVIDER']?.trim();
  const glooKey = environment['GLOO_API_KEY'];
  const glooModel = environment['GLOO_MODEL'];
  const openAiKey = environment['OPENAI_API_KEY'];
  const openAiModel = environment['OPENAI_MODEL'];
  if (
    selected === undefined &&
    glooKey === undefined &&
    glooModel === undefined &&
    openAiKey === undefined &&
    openAiModel === undefined
  ) {
    return undefined;
  }
  const provider =
    selected ??
    (glooKey !== undefined || glooModel !== undefined ? 'gloo' : 'openai');
  if (provider === 'gloo') {
    if (!glooKey || !glooModel)
      throw new Error('AI provider configuration is incomplete');
    return createGlooProvider({ apiKey: glooKey, model: glooModel }, request);
  }
  if (provider === 'openai') {
    if (!openAiKey || !openAiModel)
      throw new Error('AI provider configuration is incomplete');
    return createOpenAiProvider(
      { apiKey: openAiKey, model: openAiModel },
      request,
    );
  }
  throw new Error('AI provider is unsupported');
}
