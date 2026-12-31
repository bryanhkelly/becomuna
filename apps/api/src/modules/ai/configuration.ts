import { createGlooProvider } from './gloo.js';
import { createOpenAiProvider } from './openai.js';
import type { AiProvider } from './provider.js';
import {
  isTextProviderName,
  textProviders,
  type TextProviderName,
} from './provider-catalog.js';

export interface ConnectedProvider {
  provider: AiProvider;
  model: string;
}

/**
 * Every provider that has both its key and its model. One that has neither,
 * or whose settings cannot be used, stays off and does not stop the others.
 */
export function loadConnectedProviders(
  environment: NodeJS.ProcessEnv = process.env,
  request: typeof fetch = fetch,
): { connected: ConnectedProvider[]; misconfigured: TextProviderName[] } {
  const connected: ConnectedProvider[] = [];
  const misconfigured: TextProviderName[] = [];
  for (const name of Object.keys(textProviders).filter(isTextProviderName)) {
    const entry = textProviders[name];
    const apiKey = environment[entry.apiKeyVariable]?.trim();
    const model = environment[entry.modelVariable]?.trim();
    if (!apiKey && !model) continue;
    try {
      if (!apiKey || !model) throw new Error('A key and a model are needed');
      connected.push({
        provider: entry.create({ apiKey, model }, request),
        model,
      });
    } catch {
      misconfigured.push(name);
    }
  }
  return { connected, misconfigured };
}

/** The provider Ask uses: ASK_AI_PROVIDER, or Gloo when it is not set. */
export function askProviderName(
  environment: NodeJS.ProcessEnv = process.env,
): TextProviderName {
  const name = environment['ASK_AI_PROVIDER']?.trim() || 'gloo';
  if (!isTextProviderName(name)) throw new Error('AI provider is unsupported');
  return name;
}

/** The one provider Launch Studio and writing help use. */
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
