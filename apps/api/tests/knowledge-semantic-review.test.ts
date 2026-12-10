import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessSemanticReport } from '../src/modules/content-intelligence/semantic-review.js';

const expected = {
  candidateDigest: 'a'.repeat(64),
  constraints: [{ id: 'negation' }, { id: 'qualification' }],
};
const report = {
  schema: 'semantic-review/v1',
  candidateDigest: expected.candidateDigest,
  findings: [
    {
      constraintId: 'negation',
      outcome: 'violated',
      rationale: 'The candidate reverses the original negation.',
    },
    {
      constraintId: 'qualification',
      outcome: 'uncertain',
      rationale: 'The scope limitation was omitted.',
    },
  ],
};

void test('SEM-01/02: violation, uncertainty and missing evidence block semantic review', () => {
  const blocked = assessSemanticReport(report, expected);
  assert.deepEqual(blocked.blocking, ['negation', 'qualification']);
  assert.equal(blocked.state, 'blocked');
  assert.deepEqual(
    assessSemanticReport({ ...report, findings: [] }, expected).blocking,
    ['negation', 'qualification'],
  );
  assert.throws(() =>
    assessSemanticReport(
      { ...report, candidateDigest: 'b'.repeat(64) },
      expected,
    ),
  );
  assert.throws(() =>
    assessSemanticReport(
      { ...report, findings: [report.findings[0], report.findings[0]] },
      expected,
    ),
  );
  const passing = assessSemanticReport(
    {
      ...report,
      findings: report.findings.map((finding) => ({
        ...finding,
        outcome: 'satisfied',
        rationale: 'Controlled passing fixture.',
      })),
    },
    expected,
  );
  assert.equal(passing.state, 'requires_editorial_review');
  assert.equal(passing.readyForRelease, false);
});
