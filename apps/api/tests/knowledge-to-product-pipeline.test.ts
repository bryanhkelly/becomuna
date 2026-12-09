import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSyntheticLesson } from './knowledge-to-product-fixture.js';
import { validateGenerationSpec } from '../src/modules/instruction/generation-spec.js';

void test('synthetic source produces four pinned private specifications deterministically', (context) => {
  const first = buildSyntheticLesson();
  const second = buildSyntheticLesson();
  assert.deepEqual(first, second);
  assert.deepEqual(
    first.generation.map((item) => item.spec.kind),
    ['speech', 'study_guide', 'assessment', 'feedback'],
  );
  assert.equal(first.instruction.alignment[0]?.state, 'complete');
  for (const artifact of first.generation) {
    assert.equal(artifact.spec.knowledgeDigest, first.knowledge.digest);
    assert.equal(artifact.spec.instructionDigest, first.instruction.digest);
    assert.equal(artifact.readyForRelease, false);
  }
  assert.equal(first.readyForRelease, false);
  context.diagnostic(
    JSON.stringify({
      source: first.extraction.sourceDigest,
      extraction: first.extraction.digest,
      normalized: first.normalized.digest,
      knowledge: first.knowledge.digest,
      instruction: first.instruction.digest,
      generation: first.generation.map(({ digest, spec }) => ({
        kind: spec.kind,
        digest,
      })),
      readyForRelease: false,
    }),
  );
});

void test('generation rejects vendor options, missing provenance and weaker speech control', () => {
  const { generation, context } = buildSyntheticLesson();
  const speech = generation[0]!.spec;
  assert.equal(speech.kind, 'speech');
  assert.throws(() =>
    validateGenerationSpec({ ...speech, provider: 'arbitrary' }, context),
  );
  assert.throws(() =>
    validateGenerationSpec(
      { ...speech, control: 'bounded_adaptation' },
      context,
    ),
  );
  assert.throws(
    () =>
      validateGenerationSpec(
        {
          ...speech,
          segments: [
            { id: 'x', text: 'Unrelated', knowledgeBlockIds: ['missing'] },
          ],
        },
        context,
      ),
    /Unknown generation provenance/,
  );
  assert.throws(
    () =>
      validateGenerationSpec(
        {
          ...speech,
          instructionDigest: 'a'.repeat(64),
        },
        context,
      ),
    /Generation dependency mismatch/,
  );
});
