import { z } from 'zod';
import { semanticDigest } from '../../foundation/semantic-identity.js';
import type {
  DocumentCoverage,
  DocumentExtraction,
} from './document-extraction.js';
import { resolveLocator, type Extraction, type Locator } from './extraction.js';
import type { Rights } from './knowledge.js';

export const ISSUE_TAGS = [
  'rights',
  'conflict',
  'safety',
  'reference',
  'currency',
  'accessibility',
  'coverage',
] as const;

/** What an open issue does to the content that carries it. */
export const ISSUE_EFFECTS = [
  'blocks_release',
  'blocks_external_use',
  'review',
  /** Not a defect: the passage must survive into every derivative. */
  'preserve',
] as const;

export const ISSUE_OWNERS = [
  'rights_owner',
  'author',
  'safety_reviewer',
  'editor',
] as const;

type Tag = (typeof ISSUE_TAGS)[number];
type Effect = (typeof ISSUE_EFFECTS)[number];
type Owner = (typeof ISSUE_OWNERS)[number];
type Passage = {
  assetId: string;
  locator: {
    sourceDigest: string;
    extractionDigest: string;
    path: string;
    start: number;
    end: number;
  };
};

export type SourceIssue = {
  id: string;
  code: string;
  tags: Tag[];
  effect: Effect;
  owner: Owner;
  origin: 'detected' | 'reported';
  summary: string;
  /** Sources concerned. No passages means the whole source. */
  assetIds: string[];
  passages: Passage[];
};

export interface IssueSource {
  assetId: string;
  extraction: Extraction;
  grant: Rights;
  document?: { extraction: DocumentExtraction; coverage: DocumentCoverage };
}

const label = z.string().trim().min(1).max(500);
const reportedSchema = z.strictObject({
  code: z.string().regex(/^[a-z][a-z0-9_]{2,63}$/),
  tags: z.array(z.enum(ISSUE_TAGS)).min(1).max(ISSUE_TAGS.length),
  effect: z.enum(ISSUE_EFFECTS),
  owner: z.enum(ISSUE_OWNERS),
  summary: label,
  assetIds: z.array(label).min(1).max(21),
  /** Exact source wording; a quotation that is absent is rejected. */
  quotations: z
    .array(
      z.strictObject({ assetId: label, text: z.string().min(1).max(2000) }),
    )
    .max(50)
    .default([]),
});
export type ReportedIssue = z.input<typeof reportedSchema>;

const MAX_PASSAGES = 500;

type Rule = {
  code: string;
  tags: Tag[];
  effect: Effect;
  owner: Owner;
  summary: string;
  pattern: RegExp;
};

/** Lexical rules over one line of source text. They propose a tag for a
 * person to settle; they never establish that a source is clear or correct. */
const LINE_RULES: readonly Rule[] = [
  {
    code: 'rights_reserved',
    tags: ['rights'],
    effect: 'blocks_release',
    owner: 'rights_owner',
    summary:
      'The source reserves rights or requires written permission. Record the permission that covers this use.',
    pattern:
      /\ball rights reserved\b|\bprior written (?:permission|consent)\b|\bwithout (?:the )?(?:express |prior )*(?:written )?(?:permission|consent) of\b|\bmay not be (?:reproduced|copied|adapted|distributed)\b/i,
  },
  {
    code: 'scope_notice',
    tags: ['safety'],
    effect: 'preserve',
    owner: 'safety_reviewer',
    summary: 'Professional-advice notice. Keep it unaltered.',
    pattern:
      /\b(?:does not constitute|is not|not a substitute for)\b[^.\n]{0,80}\b(?:medical|clinical|psychological|legal|professional)\b[^.\n]{0,60}\b(?:advice|treatment|care)\b/i,
  },
  {
    code: 'crisis_contact',
    tags: ['safety'],
    effect: 'preserve',
    owner: 'safety_reviewer',
    summary: 'Crisis or emergency contact. Keep it unaltered.',
    pattern:
      /\b(?:crisis|suicide|emergency|help ?line|hotline|lifeline)\b[^\n]{0,160}(?:\b(?:911|988|112|999)\b|\b\d{3}[-. ]\d{3}[-. ]\d{4}\b)/i,
  },
  {
    code: 'health_instruction',
    tags: ['safety'],
    effect: 'blocks_release',
    owner: 'safety_reviewer',
    summary:
      'Overdose or emergency-medication guidance. A qualified person must confirm the wording.',
    pattern: /\b(?:naloxone|narcan|epinephrine|epipen|overdose response)\b/i,
  },
  {
    code: 'unverified_placeholder',
    tags: ['reference'],
    effect: 'blocks_release',
    owner: 'author',
    summary:
      'The source says this entry is unfinished. Only its author can complete it.',
    pattern:
      /\bplaceholders?\b|\b(?:citation|reference) needed\b|\bto be (?:confirmed|supplied|completed) by\b|\b(?:must|needs? to) be confirmed by\b|\[(?:insert|tbd|tbc|todo)\b/i,
  },
  {
    code: 'dated_statistic',
    tags: ['currency'],
    effect: 'review',
    owner: 'editor',
    summary: 'Statistic tied to a year. Check that it is still current.',
    pattern:
      /^(?=.*\b(?:19|20)\d{2}\b)(?=.*(?:\b\d[\d.,]*\s?(?:percent|million|billion|deaths|people|adults|children)\b|\d\s?%)).+$/i,
  },
];

const COUNTS = [
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
];

function passage(
  source: IssueSource,
  path: string,
  start: number,
  end: number,
): Passage {
  return {
    assetId: source.assetId,
    locator: {
      sourceDigest: source.extraction.sourceDigest,
      extractionDigest: source.extraction.digest,
      path,
      start,
      end,
    },
  };
}

function* matches(source: IssueSource, pattern: RegExp) {
  const { raw, sections } = source.extraction;
  for (const section of sections) {
    const body = raw.slice(section.start, section.end);
    for (const match of body.matchAll(pattern)) {
      const start = section.start + match.index;
      yield {
        match,
        at: passage(source, section.path, start, start + match[0].length),
      };
    }
  }
}

const key = (value: string) =>
  value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();

function issue(input: Omit<SourceIssue, 'id'>): SourceIssue {
  if (input.passages.length > MAX_PASSAGES) {
    throw new Error('Source issue passage limit');
  }
  const content = {
    ...input,
    tags: [...new Set(input.tags)].sort(),
    assetIds: [...new Set(input.assetIds)].sort(),
  };
  // Identity follows the passages, so a changed source reopens the issue.
  return { ...content, id: semanticDigest('source-issue/v1', [], content) };
}

/** Sources that state different values for one fact, with no value shared. */
function disagreement(
  stated: ReadonlyMap<string, ReadonlyMap<string, Passage[]>>,
): Passage[] | null {
  const entries = [...stated.values()];
  const conflicting = entries.some((left, index) =>
    entries
      .slice(index + 1)
      .some((right) => ![...left.keys()].some((value) => right.has(value))),
  );
  return conflicting
    ? entries.flatMap((values) => [...values.values()].flat())
    : null;
}

type Statements = Map<string, Map<string, Map<string, Passage[]>>>;

function state(
  statements: Statements,
  fact: string,
  assetId: string,
  value: string,
  at: Passage,
) {
  const sources =
    statements.get(fact) ?? new Map<string, Map<string, Passage[]>>();
  const values = sources.get(assetId) ?? new Map<string, Passage[]>();
  values.set(value, [...(values.get(value) ?? []), at]);
  sources.set(assetId, values);
  statements.set(fact, sources);
}

function detectInSource(source: IssueSource): SourceIssue[] {
  const found: SourceIssue[] = [];
  const base = { origin: 'detected' as const, assetIds: [source.assetId] };
  for (const { pattern, ...rule } of LINE_RULES) {
    const passages: Passage[] = [];
    for (const { match, at } of matches(source, /[^\r\n]+/g)) {
      if (pattern.test(match[0])) passages.push(at);
    }
    if (passages.length) found.push(issue({ ...base, ...rule, passages }));
  }
  // Each mark once, at its first use.
  const marks = new Map<string, Passage>();
  for (const { match, at } of matches(
    source,
    /(?:\p{Lu}[\p{L}\p{N}-]* ){0,4}\p{Lu}[\p{L}\p{N}-]* ?[™®]/gu,
  )) {
    const mark = key(match[0].replace(/ ?[™®]/, ''));
    if (!marks.has(mark)) marks.set(mark, at);
  }
  if (marks.size) {
    found.push(
      issue({
        ...base,
        code: 'protected_mark',
        tags: ['rights'],
        effect: 'preserve',
        owner: 'rights_owner',
        summary: 'Claimed trademarks. Keep the names and marks as written.',
        passages: [...marks.values()],
      }),
    );
  }
  if (!source.grant.purposes.includes('external_generation')) {
    found.push(
      issue({
        ...base,
        code: 'external_use_not_recorded',
        tags: ['rights'],
        effect: 'blocks_external_use',
        owner: 'rights_owner',
        summary:
          'No recorded permission to send this source to an external provider.',
        passages: [],
      }),
    );
  }
  if (source.document) {
    const { extraction, coverage } = source.document;
    const prefix = extraction.inventory.unitKind + '/';
    const whole = (units: readonly number[]) =>
      source.extraction.sections
        .filter(({ path }) => units.some((unit) => path === prefix + unit))
        .map(({ path, start, end }) => passage(source, path, start, end));
    const undescribed = extraction.units.filter((unit) =>
      unit.figures.some((figure) => !figure.altText),
    );
    if (undescribed.length) {
      found.push(
        issue({
          ...base,
          code: 'figure_without_description',
          tags: ['accessibility'],
          effect: 'review',
          owner: 'author',
          summary:
            'Sections contain figures with no author description for people who cannot see them.',
          passages: whole(undescribed.map(({ index }) => index)),
        }),
      );
    }
    const unread = coverage.findings.flatMap(({ code, unit }) =>
      code === 'content_not_interpreted' && unit !== null ? [unit] : [],
    );
    if (unread.length) {
      found.push(
        issue({
          ...base,
          code: 'content_not_interpreted',
          tags: ['coverage'],
          effect: 'review',
          owner: 'editor',
          summary:
            'Sections contain material the engine found but did not read, such as text in images.',
          passages: whole(unread),
        }),
      );
    }
  }
  return found;
}

function detectConflicts(sources: readonly IssueSource[]): SourceIssue[] {
  const owners: Statements = new Map();
  const counts: Statements = new Map();
  const numbers: Statements = new Map();
  for (const source of sources) {
    for (const { match, at } of matches(
      source,
      /\btrademarks? of (?:the )?([^.;\r\n\t]{1,120})/gi,
    )) {
      state(owners, 'owner', source.assetId, key(match[1]!), at);
    }
    for (const { match, at } of matches(
      source,
      new RegExp(
        '\\b(' +
          COUNTS.join('|') +
          '|[2-9]|1[0-2])[ -](stage|pillar|step|phase|principle|domain|session|module)s?\\b',
        'gi',
      ),
    )) {
      const word = COUNTS.indexOf(match[1]!.toLowerCase());
      state(
        counts,
        match[2]!.toLowerCase(),
        source.assetId,
        word < 0 ? match[1]! : String(word + 2),
        at,
      );
    }
    for (const { match, at } of matches(
      source,
      /\bstage (\d{1,2})[.:] (\p{Lu}[\p{L}-]+)/giu,
    )) {
      state(numbers, key(match[2]!), source.assetId, match[1]!, at);
    }
  }
  const found: SourceIssue[] = [];
  const add = (
    statements: Statements,
    code: string,
    tags: Tag[],
    owner: Owner,
    summary: (fact: string) => string,
  ) => {
    for (const [fact, stated] of statements) {
      const passages = disagreement(stated);
      if (!passages) continue;
      found.push(
        issue({
          code,
          tags,
          effect: 'blocks_release',
          owner,
          origin: 'detected',
          summary: summary(fact),
          assetIds: [...stated.keys()],
          passages,
        }),
      );
    }
  };
  add(
    owners,
    'trademark_owner_conflict',
    ['rights', 'conflict'],
    'rights_owner',
    () => 'Sources name different trademark owners.',
  );
  add(
    counts,
    'count_conflict',
    ['conflict'],
    'author',
    (fact) => 'Sources give a different number of ' + fact + 's.',
  );
  add(
    numbers,
    'stage_number_conflict',
    ['conflict'],
    'author',
    (fact) => 'Sources number the stage "' + fact + '" differently.',
  );
  return found;
}

function resolveReported(
  input: ReportedIssue,
  sources: readonly IssueSource[],
): SourceIssue {
  const { quotations, ...reported } = reportedSchema.parse(input);
  const known = (assetId: string) => {
    const source = sources.find((item) => item.assetId === assetId);
    if (!source) throw new Error('Reported issue names an unknown source');
    return source;
  };
  reported.assetIds.forEach(known);
  const passages = quotations.map(({ assetId, text }) => {
    if (!reported.assetIds.includes(assetId)) {
      throw new Error('Reported issue names an unknown source');
    }
    const source = known(assetId);
    for (const section of source.extraction.sections) {
      const start = source.extraction.raw.indexOf(text, section.start);
      if (start >= 0 && start + text.length <= section.end) {
        return passage(source, section.path, start, start + text.length);
      }
    }
    throw new Error('Reported issue quotes absent source text');
  });
  return issue({ ...reported, origin: 'reported', passages });
}

/** Tags rights, conflict, safety and quality issues on exact source passages.
 * An empty register means no rule matched, not that the sources are clear. */
export function buildIssueRegister(
  sources: readonly IssueSource[],
  reported: readonly ReportedIssue[] = [],
) {
  if (reported.length > 200) throw new Error('Reported issue limit');
  const issues = [
    ...sources.flatMap(detectInSource),
    ...detectConflicts(sources),
    ...reported.map((item) => resolveReported(item, sources)),
  ].sort((a, b) => a.code.localeCompare(b.code) || a.id.localeCompare(b.id));
  if (new Set(issues.map(({ id }) => id)).size !== issues.length) {
    throw new Error('Duplicate source issue');
  }
  for (const { passages } of issues) {
    for (const { assetId, locator } of passages) {
      resolveLocator(
        sources.find((item) => item.assetId === assetId)!.extraction,
        locator,
      );
    }
  }
  const content = { issues, sourcesCleared: false as const };
  return {
    ...content,
    digest: semanticDigest(
      'issue-register/v1',
      sources.map(({ extraction }) => extraction.digest),
      content,
    ),
  };
}

export type IssueRegister = ReturnType<typeof buildIssueRegister>;

/** Confirms a register still belongs to the package that pins it. */
export function assertIssueRegister(
  register: IssueRegister,
  extractionDigests: readonly string[],
  expectedDigest: string,
) {
  const content = {
    issues: register.issues,
    sourcesCleared: register.sourcesCleared,
  };
  if (
    register.digest !== expectedDigest ||
    semanticDigest('issue-register/v1', extractionDigests, content) !==
      expectedDigest
  ) {
    throw new Error('Issue register identity mismatch');
  }
}

/** The issues a block inherits from the passages it was derived from. */
export function tagBlocks(
  register: IssueRegister,
  blocks: readonly { id: string; locators: readonly Locator[] }[],
) {
  return blocks.flatMap(({ id, locators }) => {
    const issues = register.issues.filter(({ passages }) =>
      passages.some(({ locator }) =>
        locators.some(
          (item) =>
            item.extractionDigest === locator.extractionDigest &&
            item.start < locator.end &&
            item.end > locator.start,
        ),
      ),
    );
    return issues.length
      ? [
          {
            blockId: id,
            tags: [...new Set(issues.flatMap(({ tags }) => tags))].sort(),
            issueIds: issues.map((item) => item.id),
          },
        ]
      : [];
  });
}

const decisionSchema = z.strictObject({
  issueId: z.string().regex(/^[a-f0-9]{64}$/),
  outcome: z.enum(['resolved', 'accepted']),
  decidedBy: label,
  rationale: z.string().trim().min(1).max(2000),
  /** The record relied on, such as a stored permission letter. */
  evidence: label.optional(),
});
export type IssueDecision = z.input<typeof decisionSchema>;

/** Applies people's decisions without altering the register. Decisions must
 * come from the trusted domain, never from a model. Issues left undecided
 * stay open, and this result is not release authority. */
export function settleIssues(
  register: IssueRegister,
  input: readonly IssueDecision[],
) {
  const decided = new Set<string>();
  for (const item of input) {
    const decision = decisionSchema.parse(item);
    const target = register.issues.find(({ id }) => id === decision.issueId);
    if (!target || decided.has(decision.issueId)) {
      throw new Error('Invalid issue decision');
    }
    if (target.effect === 'preserve') {
      throw new Error('Preserved source content cannot be waived');
    }
    if (
      target.tags.includes('rights') &&
      (decision.outcome !== 'resolved' || !decision.evidence)
    ) {
      throw new Error('Rights issues require recorded evidence');
    }
    decided.add(decision.issueId);
  }
  const open = register.issues.filter(
    ({ id, effect }) => effect !== 'preserve' && !decided.has(id),
  );
  const ids = (effect: Effect) =>
    open.filter((item) => item.effect === effect).map(({ id }) => id);
  return {
    registerDigest: register.digest,
    open: open.map(({ id }) => id),
    blocksRelease: ids('blocks_release'),
    blocksExternalUse: ids('blocks_external_use'),
    preserve: register.issues
      .filter(({ effect }) => effect === 'preserve')
      .map(({ id }) => id),
    releaseAuthorized: false as const,
  };
}
