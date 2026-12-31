import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Principal } from '../src/foundation/context.js';
import {
  createOpenWeightSpeech,
  openWeightSpeechModels,
} from '../src/modules/ai/open-weight-speech.js';
import {
  elevatedSpeechCapability,
  executeAuthorizedSpeech,
} from '../src/modules/ai/speech-execution-policy.js';
import {
  speechProfile,
  type SpeechRequest,
} from '../src/modules/ai/speech-provider.js';

const input: SpeechRequest = {
  operationKey: 'test-operation',
  specDigest: 'a'.repeat(64),
  profile: speechProfile,
  control: 'exact_text',
  segmentId: 'segment-1',
  language: 'en-US',
  text: 'Synthetic source.',
};
const principal: Principal = {
  sessionId: 'session',
  accountId: 'account',
  actorPersonId: 'actor',
  representedPersonId: 'actor',
  grantId: 'grant',
  grantKind: 'self',
  purpose: null,
  digest: 'session-digest',
  givenName: 'Synthetic',
  familyName: 'Actor',
  representedGivenName: 'Synthetic',
  representedFamilyName: 'Actor',
  expiresAt: '2099-01-01T00:00:00Z',
  authenticationMethod: 'fixture',
  organizations: [],
  workspace: {
    state: 'resolved',
    organizationId: 'org',
    organizationName: 'Fixture',
    operationId: null,
    operationName: null,
    siteId: null,
    siteName: null,
    siteScoped: false,
    siteRunsOperation: false,
    selectedSiteId: null,
    roles: [],
    capabilities: [elevatedSpeechCapability],
    operationIds: [],
    organizationWide: true,
  },
};

void test('ordinary or delegated actors and denied intent cannot cause egress', async () => {
  let calls = 0;
  let reservations = 0;
  const provider = createOpenWeightSpeech(
    'kokoro-82m',
    {
      approvedDestination: 'https://speech.example.invalid',
      workerToken: 'fixture',
      configurationRevision: 'v1',
      modelRevision: 'a'.repeat(40),
      approvedVoice: 'fixture',
    },
    () => {
      calls++;
      return Promise.reject(new Error('fixture'));
    },
  );
  const consume = () => {
    reservations++;
    return Promise.resolve('denied' as const);
  };
  await assert.rejects(
    executeAuthorizedSpeech(
      { ...principal, workspace: { ...principal.workspace, capabilities: [] } },
      'kokoro-82m',
      'v1',
      provider,
      input,
      consume,
    ),
    /denied/,
  );
  await assert.rejects(
    executeAuthorizedSpeech(
      { ...principal, representedPersonId: 'other' },
      'kokoro-82m',
      'v1',
      provider,
      input,
      consume,
    ),
    /denied/,
  );
  assert.equal(reservations, 0);
  await assert.rejects(
    executeAuthorizedSpeech(
      principal,
      'kokoro-82m',
      'v1',
      provider,
      input,
      consume,
    ),
    /denied/,
  );
  assert.equal(reservations, 1);
  assert.equal(calls, 0);
});

void test('every open-weight speech candidate maps to its pinned model without fallback', async () => {
  for (const candidate of Object.keys(
    openWeightSpeechModels,
  ) as (keyof typeof openWeightSpeechModels)[]) {
    let calls = 0;
    const provider = createOpenWeightSpeech(
      candidate,
      {
        approvedDestination: 'https://speech.example.invalid',
        workerToken: 'fixture',
        configurationRevision: 'v1',
        modelRevision: 'a'.repeat(40),
        approvedVoice: 'fixture',
      },
      (url, options) => {
        calls++;
        assert.equal(url, 'https://speech.example.invalid/v1/speech');
        assert.equal(options?.redirect, 'error');
        assert.ok(typeof options?.body === 'string');
        const body: unknown = JSON.parse(options.body);
        assert.deepEqual(body, {
          ...input,
          model: openWeightSpeechModels[candidate],
          modelRevision: 'a'.repeat(40),
          voice: 'fixture',
        });
        return Promise.resolve(new Response('fixture', { status: 429 }));
      },
    );
    await assert.rejects(
      executeAuthorizedSpeech(
        principal,
        candidate,
        'v1',
        provider,
        input,
        (scope) => {
          assert.equal(scope.provider, candidate);
          assert.match(scope.requestDigest, /^[a-f0-9]{64}$/);
          return Promise.resolve('consumed');
        },
      ),
      { code: 'rate_limited' },
    );
    assert.equal(calls, 1);
  }
});
