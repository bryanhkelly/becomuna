import { createAnthropicProvider } from './anthropic.js';
import { createChatCompletionsProvider } from './chat-completions-provider.js';
import { createGeminiProvider } from './gemini.js';
import { createGlooProvider } from './gloo.js';
import { createOpenAiProvider } from './openai.js';
import type { AiProvider } from './provider.js';

type Create = (
  configuration: { apiKey: string; model: string },
  request?: typeof fetch,
) => AiProvider;

export interface TextProviderEntry {
  readonly apiKeyVariable: string;
  readonly modelVariable: string;
  readonly protocol: string;
  /** The only address the provider's requests go to. */
  readonly destination: string;
  /** The path of the request, without anything that depends on the model. */
  readonly path: string;
  /** Where the provider handles what it is sent, as routing policy names it. */
  readonly region: string;
  readonly create: Create;
}

const chat =
  (
    provider: string,
    endpoint: string,
    outputLimitField?: 'max_completion_tokens',
  ): Create =>
  (configuration, request) =>
    createChatCompletionsProvider(
      {
        provider,
        endpoint,
        ...configuration,
        ...(outputLimitField ? { outputLimitField } : {}),
      },
      request,
    );

/** Every text provider Becomuna can reach. Adding one is an entry here. */
export const textProviders = {
  gloo: {
    apiKeyVariable: 'GLOO_API_KEY',
    modelVariable: 'GLOO_MODEL',
    protocol: 'responses',
    destination: 'https://platform.ai.gloo.com',
    path: '/ai/v2/guarded/responses',
    region: 'us',
    create: createGlooProvider,
  },
  openai: {
    apiKeyVariable: 'OPENAI_API_KEY',
    modelVariable: 'OPENAI_MODEL',
    protocol: 'responses',
    destination: 'https://api.openai.com',
    path: '/v1/responses',
    region: 'us',
    create: createOpenAiProvider,
  },
  anthropic: {
    apiKeyVariable: 'ANTHROPIC_API_KEY',
    modelVariable: 'ANTHROPIC_MODEL',
    protocol: 'messages',
    destination: 'https://api.anthropic.com',
    path: '/v1/messages',
    region: 'global',
    create: createAnthropicProvider,
  },
  gemini: {
    apiKeyVariable: 'GEMINI_API_KEY',
    modelVariable: 'GEMINI_MODEL',
    protocol: 'generate-content',
    destination: 'https://generativelanguage.googleapis.com',
    path: '/v1beta/models',
    region: 'global',
    create: createGeminiProvider,
  },
  deepseek: {
    apiKeyVariable: 'DEEPSEEK_API_KEY',
    modelVariable: 'DEEPSEEK_MODEL',
    protocol: 'chat-completions',
    destination: 'https://api.deepseek.com',
    path: '/chat/completions',
    region: 'cn',
    create: chat('deepseek', 'https://api.deepseek.com/chat/completions'),
  },
  qwen: {
    apiKeyVariable: 'QWEN_API_KEY',
    modelVariable: 'QWEN_MODEL',
    protocol: 'chat-completions',
    destination: 'https://dashscope-intl.aliyuncs.com',
    path: '/compatible-mode/v1/chat/completions',
    region: 'sg',
    create: chat(
      'qwen',
      'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions',
    ),
  },
  kimi: {
    apiKeyVariable: 'KIMI_API_KEY',
    modelVariable: 'KIMI_MODEL',
    protocol: 'chat-completions',
    destination: 'https://api.moonshot.ai',
    path: '/v1/chat/completions',
    region: 'global',
    create: chat(
      'kimi',
      'https://api.moonshot.ai/v1/chat/completions',
      'max_completion_tokens',
    ),
  },
  huggingface: {
    apiKeyVariable: 'HUGGINGFACE_API_KEY',
    modelVariable: 'HUGGINGFACE_MODEL',
    protocol: 'chat-completions',
    destination: 'https://router.huggingface.co',
    path: '/v1/chat/completions',
    region: 'global',
    create: chat(
      'huggingface',
      'https://router.huggingface.co/v1/chat/completions',
    ),
  },
} as const satisfies Record<string, TextProviderEntry>;

export type TextProviderName = keyof typeof textProviders;

export const isTextProviderName = (name: string): name is TextProviderName =>
  Object.hasOwn(textProviders, name);
