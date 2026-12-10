import { semanticDigest, sha256 } from '../../foundation/semantic-identity.js';
import { chunkExtraction } from './chunking.js';
import {
  assertExtractionIdentity,
  reconcilePdfPages,
  resolveLocator,
  type Extraction,
  type Locator,
} from './extraction.js';
import {
  projectDocumentText,
  reconcileDocumentCoverage,
  type CoveragePolicy,
  type DocumentCoverage,
  type DocumentExtraction,
} from './document-extraction.js';
import { extractDocxDocument } from './docx-document-engine.js';
import {
  buildIssueRegister,
  tagBlocks,
  type ReportedIssue,
} from './issue-register.js';
import { requireRights, validateKnowledge } from './knowledge.js';
import { normalizeExtraction } from './normalization.js';
import {
  extractPdfDocument,
  type PdfDocumentOptions,
} from './pdf-document-engines.js';
import { extractPdfText } from './pdf-extraction.js';
import {
  inventoryReferences,
  type ExpectedReference,
} from './reference-inventory.js';

type Profile = 'preserve' | 'explain' | 'enrich' | 'extend';

interface LocalSource {
  assetId: string;
  extraction: Extraction;
  grant: unknown;
  expectedReferences?: readonly ExpectedReference[];
  document?: {
    extraction: DocumentExtraction;
    coverage: DocumentCoverage;
    policy?: CoveragePolicy;
  };
}

interface EvidenceSelection {
  assetId: string;
  locator: Locator;
  citation: string;
  expectedDigest?: string;
}

interface PackageContext {
  organizationId: string;
  packageId: string;
  revision: number;
  parentDigest?: string;
  now: number;
  profile: Profile;
}

function prepareSource(
  source: LocalSource,
  context: PackageContext,
  role: 'primary' | 'supporting',
) {
  const extraction = assertExtractionIdentity(source.extraction);
  const grant = requireRights(source.grant, {
    organizationId: context.organizationId,
    now: context.now,
    sourceDigest: extraction.sourceDigest,
    profile: role === 'primary' ? context.profile : 'preserve',
    purpose: 'local_production',
  });
  if (!source.assetId.trim()) throw new Error('Missing source asset identity');
  const coverage =
    extraction.schema === 'pdf-text-extraction/v1'
      ? reconcilePdfPages(extraction.expectedPages, extraction.pages)
      : null;
  // A verified document coverage may explicitly disposition blank units;
  // without it every PDF page must carry extracted text.
  const document = source.document
    ? verifyDocumentLineage(extraction, source.document)
    : null;
  if (coverage && !coverage.textCoverageComplete && !document) {
    throw new Error('Unresolved PDF text coverage');
  }
  // Section text alone cannot show that nothing was lost; its lineage can.
  if (extraction.schema === 'sectioned-text-extraction/v1' && !document) {
    throw new Error('Unresolved document coverage');
  }
  const normalized = normalizeExtraction(extraction);
  const references = inventoryReferences(extraction, source.expectedReferences);
  return {
    extraction,
    references,
    issueSource: {
      assetId: source.assetId,
      extraction,
      grant,
      ...(source.document ? { document: source.document } : {}),
    },
    manifest: {
      role,
      assetId: source.assetId,
      sourceDigest: extraction.sourceDigest,
      extractionDigest: extraction.digest,
      normalizationDigest: normalized.digest,
      referenceInventoryDigest: references.digest,
      rightsGrantId: grant.grantId,
      rightsRevision: grant.revision,
      coverage,
      ...(document ? { document } : {}),
    },
  };
}

/** Binds a text extraction to the document extraction and complete
 * coverage it was projected from; the projection is recomputed, not trusted.
 */
function verifyDocumentLineage(
  extraction: Extraction,
  input: NonNullable<LocalSource['document']>,
) {
  const projected = projectDocumentText(input.extraction, input.coverage);
  const coverage = reconcileDocumentCoverage(input.extraction, input.policy);
  if (
    projected.digest !== extraction.digest ||
    coverage.digest !== input.coverage.digest ||
    !coverage.complete
  ) {
    throw new Error('Document lineage mismatch');
  }
  return {
    documentExtractionDigest: input.extraction.digest,
    documentCoverageDigest: coverage.digest,
    engine: input.extraction.engine.name,
    engineProfile: input.extraction.engine.profile,
    engineVersion: input.extraction.engine.version,
    unitDispositions: coverage.counts,
  };
}

/** Controlled local evidence resolution, never a model-supplied digest alone.
 * Source and grant records must originate in the trusted domain.
 */
function resolveEvidence(
  selection: EvidenceSelection,
  supporting: ReturnType<typeof prepareSource>[],
  now: number,
) {
  const source = supporting.find(
    ({ manifest }) => manifest.assetId === selection.assetId,
  );
  if (!source || !selection.citation.trim()) {
    throw new Error('Unapproved supporting evidence');
  }
  const text = resolveLocator(source.extraction, selection.locator);
  if (!text.trim()) throw new Error('Empty evidence');
  const locator = { ...selection.locator };
  const capturedDigest = sha256(text);
  const content = {
    assetId: source.manifest.assetId,
    locator,
    citation: selection.citation,
    capturedDigest,
    rightsGrantId: source.manifest.rightsGrantId,
    rightsRevision: source.manifest.rightsRevision,
    authority: 'locally_cleared_source',
  };
  const digest = semanticDigest(
    'local-evidence/v1',
    [source.extraction.digest],
    content,
  );
  if (selection.expectedDigest && selection.expectedDigest !== digest) {
    throw new Error('Evidence identity mismatch');
  }
  return { ...content, digest, text, retrievedAt: now };
}

/** Produce a reusable, audience-independent private knowledge candidate.
 * Exact extraction coverage and local evidence are not semantic acceptance.
 * No provider invocation, external retrieval, storage or release here.
 */
export function assembleLocalKnowledgePackage(
  context: PackageContext,
  primarySource: LocalSource,
  supportingSources: readonly LocalSource[],
  selections: readonly EvidenceSelection[],
  reportedIssues: readonly ReportedIssue[] = [],
) {
  if (
    !context.organizationId.trim() ||
    !context.packageId.trim() ||
    !Number.isSafeInteger(context.revision) ||
    context.revision < 1 ||
    (context.revision === 1
      ? context.parentDigest !== undefined
      : !/^[a-f0-9]{64}$/.test(context.parentDigest ?? '')) ||
    supportingSources.length > 20 ||
    selections.length > 100
  ) {
    throw new Error('Invalid knowledge package identity');
  }
  if (
    (context.profile === 'preserve' || context.profile === 'explain') &&
    selections.length
  ) {
    throw new Error('Enrichment profile prohibits additions');
  }
  const primary = prepareSource(primarySource, context, 'primary');
  const supporting = supportingSources.map((source) =>
    prepareSource(source, context, 'supporting'),
  );
  const sources = [primary.manifest, ...supporting.map((s) => s.manifest)];
  if (
    new Set(sources.map((source) => source.assetId)).size !== sources.length
  ) {
    throw new Error('Duplicate source asset');
  }
  const evidence = selections.map((selection) =>
    resolveEvidence(selection, supporting, context.now),
  );
  const evidenceDigests = new Set(evidence.map((item) => item.digest));
  if (evidenceDigests.size !== evidence.length) {
    throw new Error('Duplicate supporting evidence');
  }

  const chunks = chunkExtraction(primary.extraction, 1200, 0);
  // Verify the union of bounded chunks exactly covers every source section.
  let cursor = 0;
  for (const section of primary.extraction.sections) {
    let offset = section.start;
    while (offset < section.end) {
      const chunk = chunks[cursor++];
      if (
        !chunk ||
        chunk.locator.path !== section.path ||
        chunk.locator.start !== offset ||
        chunk.locator.end > section.end ||
        chunk.text !== resolveLocator(primary.extraction, chunk.locator)
      ) {
        throw new Error('Incomplete source chunk coverage');
      }
      offset = chunk.locator.end;
    }
  }
  if (cursor !== chunks.length) throw new Error('Unexpected source chunk');
  const blocks = chunks
    .filter((chunk) => chunk.text.trim())
    .map((chunk, index) => ({
      id: 'source-' + (index + 1),
      kind: 'claim',
      text: chunk.text,
      origin: 'source_derived',
      sources: [chunk.locator],
      evidenceDigests: [] as string[],
    }));
  for (const [index, item] of evidence.entries()) {
    blocks.push({
      id: 'support-' + (index + 1),
      kind: 'explanation',
      text: item.text,
      origin: 'supplemental',
      sources: [],
      evidenceDigests: [item.digest],
    });
  }
  const knowledge = validateKnowledge(
    primary.extraction,
    {
      schema: 'knowledge/v1',
      extractionDigest: primary.extraction.digest,
      normalizationDigest: primary.manifest.normalizationDigest,
      profile: context.profile,
      blocks,
      constraints: [],
    },
    {
      grant: primarySource.grant,
      organizationId: context.organizationId,
      now: context.now,
      resolvedEvidence: evidenceDigests,
    },
  );
  const issues = buildIssueRegister(
    [primary, ...supporting].map(({ issueSource }) => issueSource),
    reportedIssues,
  );
  const evidenceLocators = new Map(
    evidence.map((item) => [item.digest, item.locator]),
  );
  const blockIssues = tagBlocks(
    issues,
    blocks.map((block) => ({
      id: block.id,
      locators: [
        ...block.sources,
        ...block.evidenceDigests.map((item) => evidenceLocators.get(item)!),
      ],
    })),
  );
  const manifest = {
    packageId: context.packageId,
    organizationId: context.organizationId,
    revision: context.revision,
    parentDigest: context.parentDigest ?? null,
    profile: context.profile,
    researchPolicy: 'locally-cleared-only/v1',
    sources,
    knowledgeDigest: knowledge.digest,
    evidenceDigests: [...evidenceDigests],
    issueRegisterDigest: issues.digest,
    chunkCoverage: chunks.map(({ locator }) => ({ ...locator })),
    semanticReviewRequired: true,
    referenceReviewRequired: true,
  };
  const digest = semanticDigest(
    'knowledge-package/v1',
    [knowledge.digest, ...(context.parentDigest ? [context.parentDigest] : [])],
    manifest,
  );
  return {
    schema: 'knowledge-package/v1' as const,
    digest,
    manifest,
    evidence,
    referenceInventories: [primary, ...supporting].map((source) => ({
      assetId: source.manifest.assetId,
      inventory: source.references,
    })),
    issues,
    blockIssues,
    candidate: knowledge.candidate,
    reviewRequired: knowledge.reviewRequired,
    readyForRelease: false as const,
  };
}

/** Actual PDF ingestion, checking the byte-bound local grant before parsing. */
export async function ingestLocalPdfKnowledge(
  bytes: Uint8Array,
  assetId: string,
  grant: unknown,
  context: PackageContext,
  supporting: readonly LocalSource[],
  selections: readonly EvidenceSelection[],
  expectedReferences: readonly ExpectedReference[] = [],
) {
  // Take an immutable-by-ownership snapshot across the asynchronous parser.
  const source = Buffer.from(bytes);
  const resolved = requireRights(grant, {
    organizationId: context.organizationId,
    now: context.now,
    sourceDigest: sha256(source),
    profile: context.profile,
    purpose: 'local_production',
  });
  const extraction = await extractPdfText(source);
  return assembleLocalKnowledgePackage(
    context,
    { assetId, extraction, grant: resolved, expectedReferences },
    supporting,
    selections,
  );
}

type DocumentOptions = {
  policy?: CoveragePolicy;
  expectedReferences?: readonly ExpectedReference[];
};

/** Extracts and verifies one rights-cleared source so it can be the primary or
 * a supporting source. Rights are checked before the bytes are parsed, and
 * incomplete coverage is rejected.
 */
async function prepareLocalDocument(
  bytes: Uint8Array,
  assetId: string,
  grant: unknown,
  context: PackageContext,
  role: 'primary' | 'supporting',
  options: DocumentOptions,
  extract: (source: Buffer) => DocumentExtraction | Promise<DocumentExtraction>,
): Promise<LocalSource> {
  const source = Buffer.from(bytes);
  const resolved = requireRights(grant, {
    organizationId: context.organizationId,
    now: context.now,
    sourceDigest: sha256(source),
    profile: role === 'primary' ? context.profile : 'preserve',
    purpose: 'local_production',
  });
  const document = await extract(source);
  const coverage = reconcileDocumentCoverage(document, options.policy);
  return {
    assetId,
    extraction: projectDocumentText(document, coverage),
    grant: resolved,
    expectedReferences: options.expectedReferences ?? [],
    document: {
      extraction: document,
      coverage,
      ...(options.policy ? { policy: options.policy } : {}),
    },
  };
}

export function prepareLocalPdfSource(
  bytes: Uint8Array,
  assetId: string,
  grant: unknown,
  context: PackageContext,
  role: 'primary' | 'supporting',
  options: DocumentOptions & { extraction?: Partial<PdfDocumentOptions> } = {},
) {
  return prepareLocalDocument(
    bytes,
    assetId,
    grant,
    context,
    role,
    options,
    (source) => extractPdfDocument(source, options.extraction),
  );
}

export function prepareLocalDocxSource(
  bytes: Uint8Array,
  assetId: string,
  grant: unknown,
  context: PackageContext,
  role: 'primary' | 'supporting',
  options: DocumentOptions = {},
) {
  return prepareLocalDocument(
    bytes,
    assetId,
    grant,
    context,
    role,
    options,
    extractDocxDocument,
  );
}

/** Layout/OCR-aware ingestion: the package pins the engine-independent
 * document extraction and its deterministic coverage, then consumes the
 * unchanged page-text projection.
 */
export async function ingestLocalPdfDocumentKnowledge(
  bytes: Uint8Array,
  assetId: string,
  grant: unknown,
  context: PackageContext,
  supporting: readonly LocalSource[],
  selections: readonly EvidenceSelection[],
  options: DocumentOptions & { extraction?: Partial<PdfDocumentOptions> } = {},
) {
  return assembleLocalKnowledgePackage(
    context,
    await prepareLocalPdfSource(
      bytes,
      assetId,
      grant,
      context,
      'primary',
      options,
    ),
    supporting,
    selections,
  );
}

/** The same verified path for Word sources. */
export async function ingestLocalDocxDocumentKnowledge(
  bytes: Uint8Array,
  assetId: string,
  grant: unknown,
  context: PackageContext,
  supporting: readonly LocalSource[],
  selections: readonly EvidenceSelection[],
  options: DocumentOptions = {},
) {
  return assembleLocalKnowledgePackage(
    context,
    await prepareLocalDocxSource(
      bytes,
      assetId,
      grant,
      context,
      'primary',
      options,
    ),
    supporting,
    selections,
  );
}
