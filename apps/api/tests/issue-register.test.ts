import assert from 'node:assert/strict';
import test from 'node:test';
import { sha256 } from '../src/foundation/semantic-identity.js';
import { resolveLocator } from '../src/modules/content-intelligence/extraction.js';
import {
  settleIssues,
  type ReportedIssue,
} from '../src/modules/content-intelligence/issue-register.js';
import {
  assembleLocalKnowledgePackage,
  prepareLocalDocxSource,
} from '../src/modules/content-intelligence/knowledge-package.js';
import { image, makeDocx, p } from './docx-fixture.js';

/** Invented wording only. */
const context = {
  organizationId: 'fixture-org',
  packageId: 'garden-series',
  revision: 1,
  now: 1000,
  profile: 'preserve' as const,
};

const grant = (bytes: Buffer, purposes: string[]) => ({
  grantId: 'grant',
  revision: '1',
  organizationId: 'fixture-org',
  sourceDigest: sha256(bytes),
  status: 'active',
  expiresAt: 2000,
  maximumProfile: 'preserve',
  purposes,
  destinations: purposes.includes('external_generation') ? ['gloo'] : [],
});

async function build(
  guideLines: readonly string[],
  reported: readonly ReportedIssue[] = [],
) {
  const workbook = makeDocx(
    p('Welcome', 'Titre1') +
      p('© 2026 Fern Adeyemi. All Rights Reserved.') +
      p('GrowWell Method™ is a trademark of the authors.') +
      p('This is not medical advice.') +
      p('In a crisis, call 988.') +
      p('The method has seven stages.') +
      p('Stage 2: Rooting') +
      p('Plain Page', 'Titre1') +
      p('Water the beds in the morning.') +
      p('Numbers', 'Titre1') +
      p('In 2024, 40 percent of beds failed.') +
      p('The entry below is a placeholder.') +
      p({ xml: image('rId1').xml }),
    {
      relationships:
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/a.png"/>',
      parts: [{ name: 'word/media/a.png', data: 'fixture image' }],
    },
  );
  const guide = makeDocx(
    p('Guide', 'Titre1') + guideLines.map((line) => p(line)).join(''),
  );
  const sources = [
    await prepareLocalDocxSource(
      workbook,
      'workbook',
      grant(workbook, ['local_production']),
      context,
      'primary',
    ),
    await prepareLocalDocxSource(
      guide,
      'guide',
      grant(guide, ['local_production', 'external_generation']),
      context,
      'supporting',
    ),
  ] as const;
  const result = assembleLocalKnowledgePackage(
    context,
    sources[0],
    [sources[1]],
    [],
    reported,
  );
  const quoted = (code: string) =>
    result.issues.issues
      .filter((item) => item.code === code)
      .flatMap(({ passages }) =>
        passages.map(({ assetId, locator }) =>
          resolveLocator(
            sources.find((item) => item.assetId === assetId)!.extraction,
            locator,
          ),
        ),
      );
  return { result, quoted };
}

const CONFLICTING = [
  'GrowWell Method™ is a trademark of Orchard House.',
  'Teach the five stages slowly.',
  'Stage 1: Rooting',
];

void test('IR-01: issues are tagged on exact source passages', async () => {
  const { result, quoted } = await build(CONFLICTING);
  assert.deepEqual(quoted('rights_reserved'), [
    '© 2026 Fern Adeyemi. All Rights Reserved.',
  ]);
  assert.deepEqual(quoted('scope_notice'), ['This is not medical advice.']);
  assert.deepEqual(quoted('crisis_contact'), ['In a crisis, call 988.']);
  assert.deepEqual(quoted('dated_statistic'), [
    'In 2024, 40 percent of beds failed.',
  ]);
  assert.deepEqual(quoted('unverified_placeholder'), [
    'The entry below is a placeholder.',
  ]);
  const codes = result.issues.issues.map(({ code }) => code);
  for (const code of [
    'protected_mark',
    'figure_without_description',
    'content_not_interpreted',
  ]) {
    assert.ok(codes.includes(code), code);
  }
  // Only the source without recorded provider permission is tagged for it.
  assert.deepEqual(
    result.issues.issues
      .filter(({ code }) => code === 'external_use_not_recorded')
      .map(({ assetIds }) => assetIds),
    [['workbook']],
  );
  assert.equal(result.issues.sourcesCleared, false);
});

void test('IR-02: contradictions cite every source and agreement is quiet', async () => {
  const { result, quoted } = await build(CONFLICTING);
  assert.deepEqual(quoted('count_conflict'), ['seven stages', 'five stages']);
  assert.deepEqual(quoted('stage_number_conflict'), [
    'Stage 2: Rooting',
    'Stage 1: Rooting',
  ]);
  const owner = result.issues.issues.find(
    ({ code }) => code === 'trademark_owner_conflict',
  )!;
  assert.deepEqual(owner.tags, ['conflict', 'rights']);
  assert.deepEqual(owner.assetIds, ['guide', 'workbook']);

  const agreed = await build([
    'GrowWell Method™ is a trademark of the authors.',
    'Teach the 7 stages slowly.',
    'Stage 2: Rooting',
  ]);
  assert.ok(
    agreed.result.issues.issues.every(({ tags }) => !tags.includes('conflict')),
  );
});

void test('IR-03: blocks inherit the tags of their passages', async () => {
  const { result } = await build(CONFLICTING);
  const tagsFor = (phrase: string) => {
    const block = result.candidate.blocks.find(({ text }) =>
      text.includes(phrase),
    )!;
    return result.blockIssues.find(({ blockId }) => blockId === block.id)?.tags;
  };
  assert.ok(tagsFor('All Rights Reserved')!.includes('rights'));
  assert.ok(tagsFor('All Rights Reserved')!.includes('safety'));
  assert.equal(tagsFor('Water the beds'), undefined);
  assert.equal(result.manifest.issueRegisterDigest, result.issues.digest);
});

void test('IR-04: people can report issues but not misquote a source', async () => {
  const report: ReportedIssue = {
    code: 'provider_terms_unconfirmed',
    tags: ['rights'],
    effect: 'blocks_external_use',
    owner: 'rights_owner',
    summary: 'Confirm that the permission covers the provider terms.',
    assetIds: ['guide'],
  };
  const { result } = await build(CONFLICTING, [report]);
  const reported = result.issues.issues.find(
    ({ origin }) => origin === 'reported',
  )!;
  assert.deepEqual(reported.passages, []);
  await assert.rejects(
    build(CONFLICTING, [
      { ...report, quotations: [{ assetId: 'guide', text: 'Never written' }] },
    ]),
    /absent source text/,
  );
  await assert.rejects(
    build(CONFLICTING, [{ ...report, assetIds: ['elsewhere'] }]),
    /unknown source/,
  );
});

void test('IR-05: decisions close issues without waiving protections', async () => {
  const { result } = await build(CONFLICTING);
  const id = (code: string) =>
    result.issues.issues.find((item) => item.code === code)!.id;
  const decide = (code: string, extra: object = {}) => ({
    issueId: id(code),
    outcome: 'resolved' as const,
    decidedBy: 'reviewer',
    rationale: 'Checked with the author.',
    ...extra,
  });
  const before = settleIssues(result.issues, []);
  assert.ok(before.blocksRelease.includes(id('count_conflict')));
  assert.deepEqual(before.blocksExternalUse, [id('external_use_not_recorded')]);
  assert.ok(before.preserve.includes(id('crisis_contact')));
  assert.ok(!before.open.includes(id('crisis_contact')));

  const after = settleIssues(result.issues, [
    decide('count_conflict'),
    decide('rights_reserved', { evidence: 'permission-letter-1' }),
  ]);
  assert.ok(!after.blocksRelease.includes(id('count_conflict')));
  assert.ok(!after.blocksRelease.includes(id('rights_reserved')));
  assert.equal(after.releaseAuthorized, false);

  assert.throws(
    () => settleIssues(result.issues, [decide('rights_reserved')]),
    /recorded evidence/,
  );
  assert.throws(
    () =>
      settleIssues(result.issues, [
        decide('rights_reserved', { outcome: 'accepted', evidence: 'x' }),
      ]),
    /recorded evidence/,
  );
  assert.throws(
    () => settleIssues(result.issues, [decide('crisis_contact')]),
    /cannot be waived/,
  );

  // A changed source reopens the issue: the old decision no longer applies.
  const changed = await build([...CONFLICTING, 'Use all five stages.']);
  assert.throws(
    () => settleIssues(changed.result.issues, [decide('count_conflict')]),
    /Invalid issue decision/,
  );
});
