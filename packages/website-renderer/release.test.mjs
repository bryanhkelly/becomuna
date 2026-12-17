import assert from 'node:assert/strict';
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { URL } from 'node:url';
import { canonicalJson, rendererIdentity, sha256 } from './identity.mjs';
import { bindWebsiteSnapshot, renderWebsiteSnapshot } from './snapshot.mjs';
import {
  validateTemplateRelease,
  validateTemplateReleasePayload,
} from './release.mjs';

const { packs, fixtures } = JSON.parse(
  readFileSync(new URL('./fixtures.json', import.meta.url), 'utf8'),
);
const revision = 'a'.repeat(40);
function prepareRelease(directory, changes = {}) {
  const entries = packs.map((pack) => {
    const file = pack.id + '.json';
    const bytes = JSON.stringify(pack);
    writeFileSync(join(directory, file), bytes);
    return { id: pack.id, version: pack.version, file, sha256: sha256(bytes) };
  });
  const manifest = {
    format: 'becomuna-template-release/v1',
    releaseId: 'candidate-portfolio',
    version: '0.1.0',
    sourceRevision: revision,
    renderer: rendererIdentity(),
    packs: entries,
    ...changes,
  };
  const bytes = JSON.stringify(manifest);
  writeFileSync(join(directory, 'manifest.json'), bytes);
  return { manifestSha256: sha256(bytes), sourceRevision: revision };
}

test('dry run returns pinned data-only contracts and reproducible actual website snapshots', () => {
  const directory = mkdtempSync(join(tmpdir(), 'becomuna-release-'));
  try {
    const approval = prepareRelease(directory);
    const result = validateTemplateRelease(directory, approval);
    assert.equal(result.installed, false);
    assert.equal(result.packs.length, 2);
    assert.deepEqual(validateTemplateRelease(directory, approval), result);
    const outputs = [];
    for (const pack of result.packs) {
      for (const fixture of fixtures) {
        const snapshot = {
          templateContract: pack.contract,
          brandTokens: fixture.brand,
          content: { website: fixture.website, content: fixture.content },
        };
        const preview = renderWebsiteSnapshot(snapshot);
        assert.deepEqual(
          renderWebsiteSnapshot(JSON.parse(JSON.stringify(snapshot))),
          preview,
        );
        assert.ok(preview.html.includes('#site-page-offerings'));
        assert.ok(preview.html.includes('Content-Security-Policy'));
        assert.ok(preview.html.includes(fixture.brand.primary));
        assert.ok(!preview.html.includes('<script'));
        outputs.push(preview.definitionDigest);
      }
    }
    assert.equal(new Set(outputs).size, 4);
    const legacy = {
      templateContract: { purpose: 'adult-learning' },
      brandTokens: {},
      content: {},
    };
    assert.equal(bindWebsiteSnapshot(legacy), null);
    const snapshot = {
      templateContract: result.packs[0].contract,
      brandTokens: fixtures[0].brand,
      content: { website: fixtures[0].website, content: fixtures[0].content },
    };
    for (const bad of [
      { ...snapshot, content: { ...snapshot.content, pack: packs[1] } },
      { ...snapshot, content: { ...snapshot.content, privateWip: 'private' } },
      {
        ...snapshot,
        templateContract: { ...snapshot.templateContract, pack: packs[1] },
      },
      {
        ...snapshot,
        templateContract: {
          ...snapshot.templateContract,
          renderer: { ...rendererIdentity(), rendererSha256: 'f'.repeat(64) },
        },
      },
    ]) {
      assert.throws(() => renderWebsiteSnapshot(bad));
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('release dry run rejects unapproved, incompatible, modified, unexpected and linked files', () => {
  const directory = mkdtempSync(join(tmpdir(), 'becomuna-release-'));
  try {
    let approval = prepareRelease(directory);
    assert.throws(() =>
      validateTemplateRelease(directory, {
        ...approval,
        manifestSha256: 'b'.repeat(64),
      }),
    );
    assert.throws(() =>
      validateTemplateRelease(directory, {
        ...approval,
        sourceRevision: 'b'.repeat(40),
      }),
    );
    writeFileSync(join(directory, packs[0].id + '.json'), '{}');
    assert.throws(() => validateTemplateRelease(directory, approval));
    approval = prepareRelease(directory);
    writeFileSync(join(directory, 'unexpected.js'), 'throw new Error()');
    assert.throws(() => validateTemplateRelease(directory, approval));
    rmSync(join(directory, 'unexpected.js'));
    const file = join(directory, packs[0].id + '.json');
    rmSync(file);
    symlinkSync(join(directory, packs[1].id + '.json'), file);
    assert.throws(() => validateTemplateRelease(directory, approval));
    rmSync(file);
    approval = prepareRelease(directory, {
      renderer: { ...rendererIdentity(), version: '9.0.0' },
    });
    assert.throws(() => validateTemplateRelease(directory, approval));
    approval = prepareRelease(directory, {
      packs: [
        {
          id: 'escape',
          version: '0.1.0',
          file: '../escape.json',
          sha256: 'a'.repeat(64),
        },
      ],
    });
    assert.throws(() => validateTemplateRelease(directory, approval));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('install payload must be the complete approved release membership', () => {
  const directory = mkdtempSync(join(tmpdir(), 'becomuna-release-payload-'));
  try {
    // A canonical manifest makes the directory and payload approvals coincide.
    const entries = packs
      .map((pack) => {
        const bytes = JSON.stringify(pack);
        writeFileSync(join(directory, pack.id + '.json'), bytes);
        return {
          id: pack.id,
          version: pack.version,
          file: pack.id + '.json',
          sha256: sha256(bytes),
        };
      })
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    const bytes = canonicalJson({
      format: 'becomuna-template-release/v1',
      releaseId: 'candidate-portfolio',
      version: '0.1.0',
      sourceRevision: revision,
      renderer: rendererIdentity(),
      packs: entries,
    });
    writeFileSync(join(directory, 'manifest.json'), bytes);
    const approval = {
      manifestSha256: sha256(bytes),
      sourceRevision: revision,
    };
    const plan = validateTemplateRelease(directory, approval);
    const payload = plan.packs.map((pack) => ({
      code: pack.id,
      displayName: pack.id,
      contract: pack.contract,
    }));
    assert.deepEqual(
      validateTemplateReleasePayload(approval, payload).packs,
      plan.packs,
    );
    const clone = () => JSON.parse(JSON.stringify(payload));
    for (const mutate of [
      (p) => p.pop(),
      (p) => p.push(p[0]),
      (p) => (p[0].code = 'other'),
      (p) => (p[0].displayName = ' '),
      (p) => (p[0].contract.release.fileSha256 = 'c'.repeat(64)),
      (p) => (p[0].contract.pack.version = '9.9.9'),
      (p) => (p[0].extra = true),
    ]) {
      const changed = clone();
      mutate(changed);
      assert.throws(
        () => validateTemplateReleasePayload(approval, changed),
        undefined,
        String(mutate),
      );
    }
    assert.throws(() =>
      validateTemplateReleasePayload(
        { ...approval, sourceRevision: 'b'.repeat(40) },
        payload,
      ),
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
