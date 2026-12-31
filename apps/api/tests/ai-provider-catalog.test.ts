import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import {
  askProviderName,
  loadConnectedProviders,
} from '../src/modules/ai/configuration.js';
import { defineAiJob } from '../src/modules/ai/job-registry.js';
import {
  isTextProviderName,
  textProviders,
  type TextProviderName,
} from '../src/modules/ai/provider-catalog.js';
import { AiProviderError } from '../src/modules/ai/provider.js';
import {
  createPlatformJobRunner,
  isReleaseOf,
  PlatformJobError,
} from '../src/platform-assistant.js';

const input = {
  instructions: 'Answer briefly.',
  input: 'Synthetic question',
  maxOutputTokens: 256,
};
const model = 'made-up-model';
const names = Object.keys(textProviders).filter(isTextProviderName);

const usage = {
  inputTokens: 10,
  outputTokens: 4,
  totalTokens: 14,
  status: 'actual',
};
const replies: Record<
  string,
  (text: string, ending?: 'cut' | 'refused') => unknown
> = {
  responses: (text, ending) => ({
    id: 'reference',
    model,
    status: ending === 'cut' ? 'incomplete' : 'completed',
    output: [
      {
        type: 'message',
        content: [
          ending === 'refused'
            ? { type: 'refusal' }
            : { type: 'output_text', text },
        ],
      },
    ],
    usage: { input_tokens: 10, output_tokens: 4, total_tokens: 14 },
  }),
  'chat-completions': (text, ending) => ({
    id: 'reference',
    model,
    choices: [
      {
        finish_reason:
          ending === 'cut'
            ? 'length'
            : ending === 'refused'
              ? 'content_filter'
              : 'stop',
        message: { content: text, reasoning_content: 'private reasoning' },
      },
    ],
    usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
  }),
  messages: (text, ending) => ({
    id: 'reference',
    model,
    stop_reason:
      ending === 'cut'
        ? 'max_tokens'
        : ending === 'refused'
          ? 'refusal'
          : 'end_turn',
    content: [
      { type: 'thinking', thinking: 'private reasoning' },
      { type: 'text', text },
    ],
    usage: { input_tokens: 7, output_tokens: 4, cache_read_input_tokens: 3 },
  }),
  'generate-content': (text, ending) => ({
    responseId: 'reference',
    modelVersion: model,
    candidates: [
      {
        finishReason:
          ending === 'cut'
            ? 'MAX_TOKENS'
            : ending === 'refused'
              ? 'SAFETY'
              : 'STOP',
        content: {
          parts: [{ text: 'private reasoning', thought: true }, { text }],
        },
      },
    ],
    usageMetadata: {
      promptTokenCount: 10,
      candidatesTokenCount: 1,
      thoughtsTokenCount: 3,
      totalTokenCount: 14,
    },
  }),
};
const reply = (name: TextProviderName, ...rest: [string, 'cut'?]) =>
  replies[textProviders[name].protocol]?.(...rest);

const connect = (name: TextProviderName, request: typeof fetch) =>
  textProviders[name].create({ apiKey: 'synthetic-key', model }, request);

for (const name of names) {
  const entry = textProviders[name];

  void test(`${name} sends one request to its own address and reads the reply`, async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const provider = connect(name, (url, init) => {
      assert.ok(typeof url === 'string' && init);
      calls.push({ url, init });
      return Promise.resolve(Response.json(reply(name, 'An answer')));
    });
    assert.deepEqual(await provider.complete(input), {
      provider: name,
      model,
      reference: 'reference',
      text: 'An answer',
      usage,
    });
    assert.equal(calls.length, 1);
    const [call] = calls;
    assert.ok(call);
    assert.ok(call.url.startsWith(entry.destination + entry.path));
    assert.ok(!call.url.includes('synthetic-key'));
    assert.equal(call.init.method, 'POST');
    assert.equal(call.init.redirect, 'error');
    const headers = [...new Headers(call.init.headers).values()];
    assert.equal(
      headers.filter((value) => value.includes('synthetic-key')).length,
      1,
    );
    const { body } = call.init;
    assert.ok(typeof body === 'string');
    assert.ok(body.includes(input.instructions) && body.includes(input.input));
    assert.ok(body.includes('256') && !body.includes('synthetic-key'));
  });

  void test(`${name} reports each failure once and repeats nothing`, async () => {
    const protocolReply = replies[entry.protocol];
    assert.ok(protocolReply);
    const cases: [() => Promise<Response>, AiProviderError['code']][] = [
      [() => Promise.reject(new Error('private detail')), 'unavailable'],
      [() => Promise.resolve(new Response('x', { status: 401 })), 'denied'],
      [() => Promise.resolve(new Response('x', { status: 403 })), 'denied'],
      [
        () => Promise.resolve(new Response('x', { status: 429 })),
        'rate_limited',
      ],
      [
        () => Promise.resolve(new Response('x', { status: 500 })),
        'unavailable',
      ],
      [() => Promise.resolve(Response.json({})), 'invalid_response'],
      [
        () => Promise.resolve(new Response('x'.repeat(128_001))),
        'invalid_response',
      ],
      [
        () => Promise.resolve(Response.json(protocolReply('Half', 'cut'))),
        'incomplete',
      ],
      [
        () => Promise.resolve(Response.json(protocolReply('No', 'refused'))),
        'refused',
      ],
      [() => Promise.resolve(Response.json(protocolReply('  '))), 'incomplete'],
    ];
    for (const [respond, code] of cases) {
      let calls = 0;
      const provider = connect(name, () => {
        calls += 1;
        return respond();
      });
      await assert.rejects(
        provider.complete(input),
        (error: unknown) =>
          error instanceof AiProviderError &&
          error.code === code &&
          !error.message.includes('private'),
      );
      assert.equal(calls, 1);
    }
  });
}

void test('a provider without its settings stays off and leaves the others on', () => {
  assert.deepEqual(loadConnectedProviders({}), {
    connected: [],
    misconfigured: [],
  });
  const { connected, misconfigured } = loadConnectedProviders({
    GLOO_API_KEY: ' key ',
    GLOO_MODEL: 'one',
    ANTHROPIC_API_KEY: 'key',
    GEMINI_API_KEY: 'key',
    GEMINI_MODEL: '../other',
    HUGGINGFACE_API_KEY: 'key',
    HUGGINGFACE_MODEL: 'maker/model:host',
    KIMI_API_KEY: '',
    KIMI_MODEL: '',
  });
  assert.deepEqual(
    connected.map(({ provider, model: chosen }) => [provider.name, chosen]),
    [
      ['gloo', 'one'],
      ['huggingface', 'maker/model:host'],
    ],
  );
  assert.deepEqual(misconfigured, ['anthropic', 'gemini']);
});

void test('Ask uses Gloo unless another provider is named', () => {
  assert.equal(askProviderName({}), 'gloo');
  assert.equal(askProviderName({ ASK_AI_PROVIDER: '' }), 'gloo');
  assert.equal(askProviderName({ ASK_AI_PROVIDER: 'gemini' }), 'gemini');
  for (const name of ['other', 'constructor'])
    assert.throws(
      () => askProviderName({ ASK_AI_PROVIDER: name }),
      /unsupported/,
    );
});

void test('a dated release is the model that was asked for; another model is not', () => {
  for (const [asked, answered] of [
    ['Model-5', 'model-5'],
    ['model-5', 'model-5-2026-11-02'],
    ['model-5', 'model-5-20261102'],
    ['maker/model:host', 'maker/model'],
  ] as const)
    assert.ok(isReleaseOf(asked, answered), `${asked} ${answered}`);
  for (const [asked, answered] of [
    ['model-5', 'model-5-mini'],
    ['model-5', 'model-50'],
    ['model-5', 'model-5-mini-2026-11-02'],
    ['model-5', 'model-4'],
  ] as const)
    assert.ok(!isReleaseOf(asked, answered), `${asked} ${answered}`);
});

const job = (allowsNoOrganization: boolean) =>
  defineAiJob({
    type: 'test.answer',
    version: 'v1',
    ownerDomain: 'test',
    definitionDigest: 'a'.repeat(64),
    inputSchema: z.strictObject({}),
    requirements: {
      capability: 'text.generate',
      outputProfile: 'test/v1',
      executionMode: 'synchronous',
      maximumOutputTokens: 256,
    },
    lane: 'interactive',
    requiredPermission: 'test',
    allowsNoOrganization,
    correctionPolicy: { maximumAttempts: 0 },
    prepare: () => ({
      request: input,
      requestDigest: 'b'.repeat(64),
      validate: (text) => text,
    }),
  });

function runner(
  allowed: TextProviderName[],
  answeringModel = model,
  allowsNoOrganization = true,
) {
  const called: string[] = [];
  const run = createPlatformJobRunner<string>({
    connections: names.map((name) => ({
      model,
      provider: connect(name, () => {
        called.push(name);
        const body = JSON.stringify(reply(name, 'An answer'));
        return Promise.resolve(
          new Response(body.replaceAll(model, answeringModel)),
        );
      }),
    })),
    allowed,
    job: job(allowsNoOrganization),
    revisionName: 'test',
    acceptReleases: true,
  });
  const claims: string[] = [];
  return {
    called,
    claims,
    run: (organizationId: string | null = null) =>
      run({
        actorId: 'person',
        organizationId,
        domain: null,
        input: {},
        operationSeed: 'seed',
        claim: ({ provider }) => {
          claims.push(provider);
          return Promise.resolve(true);
        },
      }),
  };
}

void test('the orchestrator sends the job to the provider it is told to prefer', async () => {
  for (const name of names) {
    const { run, called, claims } = runner([name], `${model}-2026-11-02`);
    const result = await run();
    assert.equal(result.output, 'An answer');
    assert.equal(result.provider, name);
    assert.equal(result.model, `${model}-2026-11-02`);
    assert.deepEqual([called, claims], [[name], [name]]);
  }
});

void test('no other provider steps in when the chosen one is missing or wrong', async () => {
  const absent = runner([]);
  await assert.rejects(
    absent.run(),
    (error: unknown) => error instanceof PlatformJobError && !error.dispatched,
  );
  assert.deepEqual([absent.called, absent.claims], [[], []]);

  const other = runner(['gloo'], 'another-model');
  await assert.rejects(
    other.run(),
    (error: unknown) =>
      error instanceof PlatformJobError &&
      error.dispatched &&
      error.reason === 'unusable',
  );
  assert.deepEqual(other.called, ['gloo']);
});

void test('only a job that allows it runs for a person without an organization', async () => {
  const strict = runner(['gloo'], model, false);
  await assert.rejects(
    strict.run(),
    (error: unknown) => error instanceof PlatformJobError && error.denied,
  );
  assert.deepEqual(strict.called, []);
  assert.equal((await strict.run('organization')).output, 'An answer');
  await assert.rejects(strict.run(' '), PlatformJobError);
});
