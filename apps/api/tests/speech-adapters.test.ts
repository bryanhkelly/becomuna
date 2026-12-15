import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createAzureSpeech,
  createElevenLabsSpeech,
} from '../src/modules/ai/speech-adapters.js';
import {
  speechProfile,
  type SpeechRequest,
} from '../src/modules/ai/speech-provider.js';

const input: SpeechRequest = {
  operationKey: 'synthetic-operation',
  specDigest: 'a'.repeat(64),
  profile: speechProfile,
  control: 'exact_text',
  segmentId: 'segment-1',
  language: 'en-US',
  text: 'A & B < C. Do not change the statement.',
};

// Synthetic silence, not live generated narration.
function wave(): Buffer {
  const bytes = Buffer.alloc(48044);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(24000, 24);
  bytes.writeUInt32LE(48000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(bytes.length - 44, 40);
  return bytes;
}

function eleven(request: typeof fetch) {
  return createElevenLabsSpeech(
    {
      apiKey: 'synthetic-key',
      configurationRevision: 'fixture-v1',
      model: 'eleven_multilingual_v2',
      approvedStockVoiceId: 'FixtureVoice',
      approvedDestination: 'https://api.elevenlabs.io',
    },
    request,
  );
}

function azure(request: typeof fetch) {
  return createAzureSpeech(
    {
      apiKey: 'synthetic-key',
      configurationRevision: 'fixture-v1',
      region: 'eastus',
      approvedStockVoice: 'en-US-JennyNeural',
      approvedDestination: 'https://eastus.tts.speech.microsoft.com',
    },
    request,
  );
}

void test('controlled PR-01/06: adapters consume one semantic input and inspect actual bytes', async () => {
  const calls: { url: string; body: string }[] = [];
  const request: typeof fetch = (url, options) => {
    assert.equal(options?.redirect, 'error');
    assert.ok(typeof url === 'string' && typeof options?.body === 'string');
    calls.push({ url, body: options.body });
    return Promise.resolve(new Response(new Uint8Array(wave())));
  };
  const a = await eleven(request).synthesize(input);
  const b = await azure(request).synthesize(input);
  assert.equal(a.digest, b.digest);
  assert.equal(a.specDigest, b.specDigest);
  assert.equal(a.profile, b.profile);
  assert.equal(a.mime, 'audio/wav');
  assert.notEqual(a.adapterRevision, b.adapterRevision);
  assert.equal(a.configurationRevision, 'fixture-v1');
  assert.equal(a.durationMs, 1000);
  assert.equal(b.semanticVerification, 'required');
  assert.match(calls[0]!.url, /^https:\/\/api\.elevenlabs\.io\//);
  assert.deepEqual(JSON.parse(calls[0]!.body) as unknown, {
    text: input.text,
    model_id: 'eleven_multilingual_v2',
  });
  assert.match(calls[1]!.body, /A &amp; B &lt; C/);
});

void test('PR-02/03/04: invalid requests and ambiguous transport do not trigger fallback', async () => {
  let calls = 0;
  const request: typeof fetch = () => {
    calls++;
    return Promise.reject(new Error('vendor secret error body'));
  };
  await assert.rejects(
    eleven(request).synthesize({ ...input, specDigest: 'invalid' }),
    { code: 'invalid_request', chargeUncertain: false },
  );
  assert.equal(calls, 0);
  await assert.rejects(eleven(request).synthesize(input), {
    message: 'Speech provider: uncertain_submission',
    chargeUncertain: true,
  });
  assert.equal(calls, 1);
  await assert.rejects(
    azure(() =>
      Promise.resolve(new Response('private', { status: 429 })),
    ).synthesize(input),
    { code: 'rate_limited', chargeUncertain: true },
  );
  await assert.rejects(
    eleven(() => Promise.resolve(new Response('not audio'))).synthesize(input),
    { code: 'invalid_response', chargeUncertain: true },
  );
  const bad = wave();
  bad.writeUInt32LE(16000, 24);
  await assert.rejects(
    azure(() => Promise.resolve(new Response(new Uint8Array(bad)))).synthesize(
      input,
    ),
    { code: 'invalid_response', chargeUncertain: true },
  );
});
