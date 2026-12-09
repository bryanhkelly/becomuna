import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createMossDialogue,
  dialogueModel,
  dialogueRequestDigest,
  type DialogueRequest,
} from '../src/modules/ai/dialogue-provider.js';
import { speechProfile } from '../src/modules/ai/speech-provider.js';

const input: DialogueRequest = {
  operationKey: 'fixture-dialogue',
  specDigest: 'a'.repeat(64),
  profile: speechProfile,
  control: 'exact_text',
  language: 'en-US',
  turns: [
    { id: 't1', speaker: 'host', text: 'What is practice?' },
    { id: 't2', speaker: 'guest', text: 'It is not graded assessment.' },
  ],
};

void test('dialogue preserves speaker and turn identity and never falls back', async () => {
  let calls = 0;
  const provider = createMossDialogue(
    {
      approvedDestination: 'https://speech.example.invalid',
      workerToken: 'fixture',
      configurationRevision: 'v1',
      modelRevision: 'a'.repeat(40),
      hostVoice: 'host',
      guestVoice: 'guest',
    },
    (url, options) => {
      calls++;
      assert.equal(url, 'https://speech.example.invalid/v1/dialogue');
      assert.equal(options?.redirect, 'error');
      assert.ok(typeof options?.body === 'string');
      assert.deepEqual(JSON.parse(options.body) as unknown, {
        ...input,
        model: dialogueModel,
        modelRevision: 'a'.repeat(40),
        voices: { host: 'host', guest: 'guest' },
      });
      return Promise.resolve(new Response('fixture', { status: 429 }));
    },
  );
  assert.notEqual(
    dialogueRequestDigest(input),
    dialogueRequestDigest({ ...input, turns: [...input.turns].reverse() }),
  );
  await assert.rejects(
    provider.synthesize({ ...input, turns: [input.turns[0]!] }),
    /Invalid dialogue request/,
  );
  assert.equal(calls, 0);
  await assert.rejects(provider.synthesize(input), { code: 'rate_limited' });
  assert.equal(calls, 1);
});
