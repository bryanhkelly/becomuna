import assert from 'node:assert/strict';
import test from 'node:test';
import { loadAiProvider } from '../src/modules/ai/configuration.js';
import { createOpenAiProvider } from '../src/modules/ai/openai.js';
import { AiProviderError } from '../src/modules/ai/provider.js';

const config = {
  apiKey: 'synthetic-openai-key',
  model: 'configured-openai-model',
};
const input = {
  instructions: 'Return JSON.',
  input: '{}',
  maxOutputTokens: 128,
};
const output = {
  id: 'openai-response',
  model: 'configured-openai-model',
  status: 'completed',
  output: [
    {
      type: 'message',
      content: [{ type: 'output_text', text: '{"ok":true}' }],
    },
  ],
  usage: { input_tokens: 10, output_tokens: 4, total_tokens: 14 },
};

void test('OpenAI is independently selected and never silently substituted', () => {
  assert.equal(
    loadAiProvider({ OPENAI_API_KEY: 'key', OPENAI_MODEL: 'model' })?.name,
    'openai',
  );
  assert.equal(
    loadAiProvider({
      AI_PROVIDER: 'openai',
      OPENAI_API_KEY: 'key',
      OPENAI_MODEL: 'model',
      GLOO_API_KEY: 'other',
      GLOO_MODEL: 'other',
    })?.name,
    'openai',
  );
  assert.throws(
    () =>
      loadAiProvider({
        AI_PROVIDER: 'openai',
        GLOO_API_KEY: 'key',
        GLOO_MODEL: 'model',
      }),
    /incomplete/,
  );
});

void test('OpenAI guarded transport behavior normalizes output and usage', async () => {
  let calls = 0;
  const provider = createOpenAiProvider(config, (url, init) => {
    calls += 1;
    assert.equal(url, 'https://api.openai.com/v1/responses');
    assert.equal(init?.redirect, 'error');
    assert.equal(
      new Headers(init?.headers).get('Authorization'),
      'Bearer synthetic-openai-key',
    );
    return Promise.resolve(Response.json(output));
  });
  assert.deepEqual(await provider.complete(input), {
    provider: 'openai',
    model: config.model,
    reference: 'openai-response',
    text: '{"ok":true}',
    usage: {
      inputTokens: 10,
      outputTokens: 4,
      totalTokens: 14,
      status: 'actual',
    },
  });
  assert.equal(calls, 1);
});

void test('OpenAI denial, rate limit, malformed, empty, refusal and incomplete responses fail explicitly', async () => {
  const cases = [
    [new Response('secret upstream detail', { status: 401 }), 'denied'],
    [new Response('secret upstream detail', { status: 403 }), 'denied'],
    [new Response('secret upstream detail', { status: 429 }), 'rate_limited'],
    [Response.json({}), 'invalid_response'],
    [Response.json({ ...output, status: 'incomplete' }), 'incomplete'],
    [Response.json({ ...output, output: [] }), 'incomplete'],
    [
      Response.json({
        ...output,
        output: [
          { type: 'message', content: [{ type: 'refusal', text: 'no' }] },
        ],
      }),
      'incomplete',
    ],
  ] as const;
  for (const [response, code] of cases) {
    const provider = createOpenAiProvider(config, () =>
      Promise.resolve(response),
    );
    await assert.rejects(
      provider.complete(input),
      (error: unknown) =>
        error instanceof AiProviderError && error.code === code,
    );
  }
});
