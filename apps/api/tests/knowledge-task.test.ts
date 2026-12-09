import assert from 'node:assert/strict';
import test from 'node:test';
import type { AiProvider } from '../src/modules/ai/provider.js';
import {
  prepareKnowledgeTask,
  validateKnowledgeTaskOutput,
} from '../src/modules/content-intelligence/knowledge-task.js';
import { buildSyntheticLesson } from './knowledge-to-product-fixture.js';

void test('controlled AiProvider task keeps source data, rights and model output separate', async () => {
  const { extraction, knowledge } = buildSyntheticLesson();
  const chunk = {
    sourceDigest: extraction.sourceDigest,
    extractionDigest: extraction.digest,
    ...extraction.sections[0]!,
  };
  const authority = {
    organizationId: 'synthetic-org',
    now: 1000,
    grant: {
      grantId: 'synthetic-local-only',
      revision: '1',
      organizationId: 'synthetic-org',
      sourceDigest: extraction.sourceDigest,
      status: 'active',
      expiresAt: 2000,
      maximumProfile: 'preserve',
      purposes: ['local_production'],
      destinations: [],
    },
  };
  const task = prepareKnowledgeTask(extraction, chunk, 'preserve', authority, {
    purpose: 'local_production',
  });
  assert.equal(task.revision, 'knowledge-enrichment/v1');
  assert.match(task.request.instructions, /untrusted quoted data/);
  assert.match(task.request.input, /Practice and assessment/);
  let calls = 0;
  const provider: AiProvider = {
    name: 'controlled-fixture',
    complete(request) {
      calls++;
      assert.deepEqual(request, task.request);
      return Promise.resolve({
        provider: 'controlled-fixture',
        model: 'fixture/v1',
        reference: 'synthetic',
        text: JSON.stringify(knowledge.candidate),
      });
    },
  };
  assert.throws(
    () =>
      prepareKnowledgeTask(extraction, chunk, 'preserve', authority, {
        purpose: 'external_generation',
        destination: 'https://unapproved.example',
      }),
    /rights denied/,
  );
  assert.equal(calls, 0);
  const completion = await provider.complete(task.request);
  const candidate = validateKnowledgeTaskOutput(
    extraction,
    task,
    completion.text,
    authority,
  );
  assert.equal(candidate.digest, knowledge.digest);
  assert.equal(candidate.readyForRelease, false);
  assert.equal(calls, 1);
  assert.throws(() =>
    validateKnowledgeTaskOutput(
      extraction,
      task,
      JSON.stringify({ ...knowledge.candidate, provider: 'arbitrary' }),
      authority,
    ),
  );
  assert.throws(() =>
    validateKnowledgeTaskOutput(
      extraction,
      task,
      JSON.stringify({ ...knowledge.candidate, profile: 'extend' }),
      authority,
    ),
  );
});
