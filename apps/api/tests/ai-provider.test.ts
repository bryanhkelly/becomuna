import assert from 'node:assert/strict';
import test from 'node:test';
import { loadAiProvider } from '../src/modules/ai/configuration.js';
import { createGlooProvider } from '../src/modules/ai/gloo.js';
import { AiProviderError } from '../src/modules/ai/provider.js';

const config = { apiKey: 'synthetic-key', model: 'configured-model' };
const input = {
  instructions: 'Return a test response.',
  input: 'Synthetic prompt',
  maxOutputTokens: 128,
};
const output = {
  id: 'response-id',
  model: 'actual-model',
  status: 'completed',
  output: [
    {
      type: 'message',
      content: [{ type: 'output_text', text: 'Synthetic result' }],
    },
  ],
};

void test('AI selection does not silently substitute a provider', () => {
  assert.equal(loadAiProvider({}), undefined);
  assert.throws(() => loadAiProvider({ AI_PROVIDER: 'gloo' }), /incomplete/);
  assert.throws(() => loadAiProvider({ AI_PROVIDER: 'other' }), /unsupported/);
  assert.equal(
    loadAiProvider({ GLOO_API_KEY: 'synthetic-key', GLOO_MODEL: 'model' })?.name,
    'gloo',
  );
});

void test('Gloo sends one guarded request and returns normalized evidence', async () => {
  let calls = 0;
  const provider = createGlooProvider(config, (url, init) => {
    calls += 1;
    assert.equal(url, 'https://platform.ai.gloo.com/ai/v2/guarded/responses');
    assert.equal(init?.method, 'POST');
    assert.equal(init?.redirect, 'error');
    assert.equal(
      new Headers(init?.headers).get('Authorization'),
      'Bearer synthetic-key',
    );
    assert.equal(
      init?.body,
      JSON.stringify({
        model: config.model,
        instructions: input.instructions,
        input: input.input,
        max_output_tokens: input.maxOutputTokens,
      }),
    );
    return Promise.resolve(Response.json(output));
  });
  assert.deepEqual(await provider.complete(input), {
    provider: 'gloo',
    model: 'actual-model',
    reference: 'response-id',
    text: 'Synthetic result',
  });
  assert.equal(calls, 1);
});

void test('incomplete and refused output never becomes a completion', async () => {
  for (const response of [
    { ...output, status: 'incomplete' },
    { ...output, output: [] },
    {
      ...output,
      output: [
        {
          type: 'message',
          content: [{ type: 'refusal', text: 'Not available' }],
        },
      ],
    },
  ]) {
    const provider = createGlooProvider(config, () =>
      Promise.resolve(Response.json(response)),
    );
    await assert.rejects(provider.complete(input), {
      name: 'AiProviderError',
      code: 'incomplete',
    });
  }
});

void test('transport and schema failures are normalized without fallback', async () => {
  for (const [request, code] of [
    [
      () => Promise.resolve(new Response('private detail', { status: 429 })),
      'rate_limited',
    ],
    [() => Promise.resolve(Response.json({})), 'invalid_response'],
    [
      () => Promise.resolve(new Response('x'.repeat(128_001))),
      'invalid_response',
    ],
    [() => Promise.reject(new Error('private failure')), 'unavailable'],
  ] as const) {
    const provider = createGlooProvider(config, request);
    await assert.rejects(
      provider.complete(input),
      (error: unknown) =>
        error instanceof AiProviderError && error.code === code,
    );
  }
});
