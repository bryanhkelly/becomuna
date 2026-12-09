import { z } from 'zod';

const text = z.string().min(1).max(16000);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const findingSchema = z.strictObject({
  constraintId: text,
  outcome: z.enum(['satisfied', 'violated', 'uncertain']),
  rationale: text,
});
const reportSchema = z.strictObject({
  schema: z.literal('semantic-review/v1'),
  candidateDigest: digest,
  findings: z.array(findingSchema).max(1000),
});

/** A structured evaluation is evidence, not editorial approval or release authority. */
export function assessSemanticReport(
  input: unknown,
  expected: {
    candidateDigest: string;
    constraints: readonly { id: string }[];
  },
) {
  const report = reportSchema.parse(input);
  if (report.candidateDigest !== expected.candidateDigest) {
    throw new Error('Semantic review candidate mismatch');
  }
  const findings = new Map<string, z.infer<typeof findingSchema>>();
  const ids = new Set(expected.constraints.map(({ id }) => id));
  for (const finding of report.findings) {
    if (!ids.has(finding.constraintId) || findings.has(finding.constraintId)) {
      throw new Error('Invalid semantic finding identity');
    }
    findings.set(finding.constraintId, finding);
  }
  const blocking = expected.constraints
    .filter(({ id }) => findings.get(id)?.outcome !== 'satisfied')
    .map(({ id }) => id);
  return {
    report,
    blocking,
    state: blocking.length ? 'blocked' : 'requires_editorial_review',
    readyForRelease: false as const,
  };
}
