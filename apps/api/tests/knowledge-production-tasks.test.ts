import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractPlainText,
  resolveLocator,
} from '../src/modules/content-intelligence/extraction.js';
import { normalizeExtraction } from '../src/modules/content-intelligence/normalization.js';
import {
  prepareSemanticTask,
  validateSemanticTaskOutput,
} from '../src/modules/content-intelligence/semantic-task.js';
import {
  prepareInstructionTask,
  validateInstructionTaskOutput,
} from '../src/modules/instruction/instruction-task.js';
import { renderPrivateTextCandidate } from '../src/modules/instruction/text-candidate.js';
import { buildSyntheticLesson } from './knowledge-to-product-fixture.js';

void test('normalization is separately pinned and leaves raw locators intact', () => {
  const raw = '# Example\r\nCafe\u0301\r\n';
  const extraction = extractPlainText(new TextEncoder().encode(raw));
  const normalized = normalizeExtraction(extraction);
  assert.equal(normalized.sections[0]?.text, '# Example\nCafé\n');
  assert.equal(resolveLocator(extraction, normalized.sections[0].locator), raw);
  assert.notEqual(normalized.digest, extraction.digest);
  assert.throws(
    () => normalizeExtraction({ ...extraction, raw: 'Changed' }),
    /identity mismatch/,
  );
});

void test('independent semantic task binds actual candidate and source context', () => {
  const { extraction, knowledge } = buildSyntheticLesson();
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
    profile: 'preserve' as const,
    purpose: 'local_production' as const,
  };
  const task = prepareSemanticTask(
    extraction,
    'Practice is graded.',
    knowledge.candidate.constraints,
    authority,
  );
  assert.match(task.request.input, /In this example/);
  assert.match(task.request.input, /not a graded assessment/);
  assert.match(task.request.input, /Practice is graded/);
  const result = validateSemanticTaskOutput(
    task,
    JSON.stringify({
      schema: 'semantic-review/v1',
      candidateDigest: task.expected.candidateDigest,
      findings: [
        {
          constraintId: 'negation',
          outcome: 'violated',
          rationale: 'Reversed the stated negation.',
        },
        {
          constraintId: 'qualification',
          outcome: 'violated',
          rationale: 'Omitted the example-specific scope.',
        },
      ],
    }),
  );
  assert.deepEqual(result.blocking, ['negation', 'qualification']);
  const corrected = prepareSemanticTask(
    extraction,
    knowledge.candidate.blocks[0]!.text,
    knowledge.candidate.constraints,
    authority,
  );
  assert.notEqual(
    corrected.expected.candidateDigest,
    task.expected.candidateDigest,
  );
  assert.throws(() =>
    validateSemanticTaskOutput(corrected, JSON.stringify(result.report)),
  );
});

void test('instruction task rejects a changed audience and leaves answer correctness for review', () => {
  const { instruction, knowledge } = buildSyntheticLesson();
  const task = prepareInstructionTask(knowledge, instruction.spec.audience);
  const result = validateInstructionTaskOutput(
    task,
    knowledge,
    JSON.stringify(instruction.spec),
  );
  assert.equal(result.digest, instruction.digest);
  assert.equal(result.readyForRelease, false);
  assert.throws(
    () =>
      validateInstructionTaskOutput(
        task,
        knowledge,
        JSON.stringify({
          ...instruction.spec,
          audience: 'Different audience',
        }),
      ),
    /audience mismatch/,
  );
  assert.deepEqual(result.reviewRequired, ['assessment-1']);
});

void test('private guide and intended transcript produce deterministic escaped HTML bytes', () => {
  const { generation } = buildSyntheticLesson();
  const speech = generation[0]!;
  const guide = generation[1]!;
  const transcript = renderPrivateTextCandidate(speech.spec, speech.digest);
  assert.equal(transcript.role, 'intended_transcript');
  assert.equal(transcript.readyForRelease, false);
  const reading = renderPrivateTextCandidate(guide.spec, guide.digest);
  assert.deepEqual(
    reading,
    renderPrivateTextCandidate(guide.spec, guide.digest),
  );
  assert.match(reading.html, /<main><h1>Study guide<\/h1>/);
  assert.equal(reading.size, Buffer.byteLength(reading.html));
  assert.throws(
    () => renderPrivateTextCandidate(guide.spec, 'b'.repeat(64)),
    /Invalid spec identity/,
  );
});
