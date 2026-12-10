import { z } from 'zod';
import { semanticDigest } from '../../foundation/semantic-identity.js';
import {
  assertExtractionIdentity,
  resolveLocator,
  type Extraction,
} from './extraction.js';

import { normalizeExtraction } from './normalization.js';

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const text = z.string().trim().min(1).max(16000);
const verbatim = z
  .string()
  .min(1)
  .max(16000)
  .refine((value) => Boolean(value.trim()));
const profile = z.enum(['preserve', 'explain', 'enrich', 'extend']);
const locator = z.strictObject({
  sourceDigest: digest,
  extractionDigest: digest,
  path: text,
  start: z.number().int().nonnegative(),
  end: z.number().int().positive(),
});
export const rightsSchema = z.strictObject({
  grantId: text,
  revision: text,
  sourceDigest: digest,
  organizationId: text,
  status: z.enum(['active', 'revoked']),
  expiresAt: z.number().int().positive(),
  maximumProfile: profile,
  purposes: z.array(
    z.enum(['local_production', 'external_generation', 'release']),
  ),
  destinations: z.array(text),
});
export type Rights = z.infer<typeof rightsSchema>;

/** Input must be resolved by the trusted domain, never supplied by a model. */
export function requireRights(
  input: unknown,
  context: {
    organizationId: string;
    sourceDigest: string;
    profile: z.infer<typeof profile>;
    purpose: Rights['purposes'][number];
    now: number;
    destination?: string;
  },
): Rights {
  const grant = rightsSchema.parse(input);
  if (context.purpose === 'release') {
    throw new Error('Native release authority is required');
  }
  const levels = profile.options;
  if (
    !Number.isFinite(context.now) ||
    grant.status !== 'active' ||
    grant.expiresAt <= context.now ||
    grant.organizationId !== context.organizationId ||
    grant.sourceDigest !== context.sourceDigest ||
    levels.indexOf(context.profile) < 0 ||
    levels.indexOf(context.profile) > levels.indexOf(grant.maximumProfile) ||
    !grant.purposes.includes(context.purpose) ||
    (context.purpose === 'external_generation' &&
      (!context.destination ||
        !grant.destinations.includes(context.destination)))
  ) {
    throw new Error('Source rights denied');
  }
  return grant;
}

export const knowledgeSchema = z.strictObject({
  schema: z.literal('knowledge/v1'),
  extractionDigest: digest,
  normalizationDigest: digest,
  profile,
  blocks: z
    .array(
      z.strictObject({
        id: text,
        kind: z.enum([
          'claim',
          'explanation',
          'example',
          'definition',
          'procedure',
          'quotation',
        ]),
        text: verbatim,
        origin: z.enum([
          'source_derived',
          'faithful_paraphrase',
          'inferred',
          'supplemental',
        ]),
        sources: z.array(locator).max(100),
        evidenceDigests: z.array(digest).max(100),
      }),
    )
    .min(1)
    .max(1000),
  constraints: z
    .array(
      z.strictObject({
        id: text,
        kind: z.enum([
          'required_meaning',
          'prohibited_meaning',
          'required_qualification',
          'exact_quotation',
          'attribution',
          'scope_limitation',
        ]),
        statement: verbatim,
        sources: z.array(locator).min(1).max(100),
      }),
    )
    .max(1000),
});

export function validateKnowledge(
  extraction: Extraction,
  input: unknown,
  authority: {
    grant: unknown;
    organizationId: string;
    now: number;
    resolvedEvidence?: ReadonlySet<string>;
  },
) {
  const candidate = knowledgeSchema.parse(input);
  const reconstructed = assertExtractionIdentity(extraction);
  if (candidate.extractionDigest !== reconstructed.digest)
    throw new Error('Extraction identity mismatch');
  const normalized = normalizeExtraction(reconstructed);
  if (candidate.normalizationDigest !== normalized.digest) {
    throw new Error('Normalization identity mismatch');
  }
  const grant = requireRights(authority.grant, {
    organizationId: authority.organizationId,
    now: authority.now,
    sourceDigest: reconstructed.sourceDigest,
    profile: candidate.profile,
    purpose: 'local_production',
  });
  const ids = new Set<string>();
  const reviewRequired: string[] = [];
  for (const block of candidate.blocks) {
    if (ids.has(block.id)) throw new Error('Duplicate block');
    ids.add(block.id);
    const passages = block.sources.map((source) =>
      resolveLocator(reconstructed, source),
    );
    const exact = passages.some((passage) => passage === block.text);
    if (block.origin === 'source_derived' && !exact)
      throw new Error('Source text mismatch');
    if (block.kind === 'quotation' && !exact)
      throw new Error('Quotation mismatch');
    if (block.origin !== 'supplemental' && passages.length === 0)
      throw new Error('Missing provenance');
    if (
      (candidate.profile === 'preserve' || candidate.profile === 'explain') &&
      (block.origin === 'inferred' || block.origin === 'supplemental')
    )
      throw new Error('Enrichment profile prohibits additions');
    // No automated claim of semantic fidelity or evidence validity.
    if (block.origin !== 'source_derived') reviewRequired.push(block.id);
    if (block.origin === 'supplemental' && block.evidenceDigests.length === 0) {
      throw new Error('Supplement lacks evidence');
    }
    if (
      block.evidenceDigests.some(
        (digest) => !authority.resolvedEvidence?.has(digest),
      )
    ) {
      throw new Error('Unresolved evidence');
    }
  }
  const constraintIds = new Set<string>();
  for (const constraint of candidate.constraints) {
    if (constraintIds.has(constraint.id))
      throw new Error('Duplicate constraint');
    constraintIds.add(constraint.id);
    const passages = constraint.sources.map((source) =>
      resolveLocator(reconstructed, source),
    );
    if (
      constraint.kind === 'exact_quotation' &&
      !passages.includes(constraint.statement)
    ) {
      throw new Error('Exact constraint mismatch');
    }
    reviewRequired.push(constraint.id);
  }
  return {
    candidate,
    digest: semanticDigest(
      candidate.schema,
      [reconstructed.digest, normalized.digest],
      candidate,
    ),
    authority: { grantId: grant.grantId, revision: grant.revision },
    reviewRequired,
    readyForRelease: false as const,
  };
}
