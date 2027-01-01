import { createGlooProvider } from './gloo.js';
import { createOpenAiProvider } from './openai.js';
import type { AiProvider } from './provider.js';
import {
  isTextProviderName,
  textProviders,
  type TextProviderName,
} from './provider-catalog.js';
import {
  filledSettings,
  requiredSettings,
  ServiceSettingsError,
} from '../../foundation/service-settings.js';

export interface ConnectedProvider {
  provider: AiProvider;
  model: string;
}

/**
 * One provider with the key set for it and the model it is asked to use, or
 * none when the key is missing or either cannot be used.
 */
export function connectTextProvider(
  name: TextProviderName,
  model: string,
  environment: NodeJS.ProcessEnv = process.env,
  request: typeof fetch = fetch,
): ConnectedProvider | undefined {
  const entry = textProviders[name];
  const apiKey = environment[entry.apiKeyVariable]?.trim();
  if (!apiKey) return undefined;
  try {
    return { provider: entry.create({ apiKey, model }, request), model };
  } catch {
    return undefined;
  }
}

/** Every provider Becomuna can reach, and whether a usable key is set. */
export function textProviderConnections(
  environment: NodeJS.ProcessEnv = process.env,
): { provider: TextProviderName; connected: boolean }[] {
  return Object.keys(textProviders)
    .filter(isTextProviderName)
    .map((provider) => ({
      provider,
      connected:
        connectTextProvider(provider, 'any-model', environment) !== undefined,
    }));
}

/** The one provider Launch Studio and writing help use. Ask reads only the
 * keys, so a key without a model leaves Ask working. */
export function loadAiProvider(
  settings: NodeJS.ProcessEnv = process.env,
  request: typeof fetch = fetch,
): AiProvider | undefined {
  const environment = filledSettings(settings);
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
  const service = 'AI provider';
  if (provider === 'gloo') {
    const gloo = requiredSettings(service, environment, [
      'GLOO_API_KEY',
      'GLOO_MODEL',
    ]);
    return createGlooProvider(
      { apiKey: gloo.GLOO_API_KEY, model: gloo.GLOO_MODEL },
      request,
    );
  }
  if (provider === 'openai') {
    const openAi = requiredSettings(service, environment, [
      'OPENAI_API_KEY',
      'OPENAI_MODEL',
    ]);
    return createOpenAiProvider(
      { apiKey: openAi.OPENAI_API_KEY, model: openAi.OPENAI_MODEL },
      request,
    );
  }
  throw new ServiceSettingsError(
    'AI provider is unsupported: AI_PROVIDER must be gloo or openai',
  );
}
