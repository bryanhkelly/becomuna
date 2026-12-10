import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assessAdultLearningDraft,
  compileAdultLearningWebsite,
} from '../src/modules/launch/adult-learning-compiler.js';
import {
  contrastingWebsite,
  shcuWebsite,
} from './fixtures/adult-learning-websites.js';

void test('two institutions compile deterministically through the same contract', () => {
  const first = compileAdultLearningWebsite(shcuWebsite);
  const second = compileAdultLearningWebsite(contrastingWebsite);
  assert.deepEqual(
    first,
    compileAdultLearningWebsite(structuredClone(shcuWebsite)),
  );
  assert.equal(first.template, second.template);
  assert.equal(first.renderVersion, second.renderVersion);
  assert.notEqual(first.content.identity, second.content.identity);
  assert.notDeepEqual(first.brandTokens, second.brandTokens);
  assert.equal(first.content.adultLearning.programs.length, 2);
  assert.deepEqual(second.content.adultLearning.community, []);
  assert.equal(first.requiresPublicationReview, true);
});

void test('private authoring context never enters the public projection', () => {
  const input = {
    ...shcuWebsite,
    sourceReferences: ['PRIVATE_SOURCE'],
    openQuestions: ['PRIVATE_QUESTION'],
    creativeDirection: 'PRIVATE_DIRECTION',
  };
  const output = JSON.stringify(compileAdultLearningWebsite(input));
  assert.doesNotMatch(output, /PRIVATE_/);
  assert.equal(
    output,
    JSON.stringify(compileAdultLearningWebsite(shcuWebsite)),
  );
});

void test('unknown fields and unsupported variants fail closed', () => {
  assert.throws(
    () => compileAdultLearningWebsite({ ...shcuWebsite, rawInput: 'private' }),
    /Unknown property/,
  );
  assert.throws(
    () =>
      compileAdultLearningWebsite({
        ...shcuWebsite,
        specification: { ...shcuWebsite.specification, template: 'other' },
      }),
    /Unsupported template/,
  );
  assert.throws(
    () =>
      compileAdultLearningWebsite({
        ...shcuWebsite,
        specification: {
          ...shcuWebsite.specification,
          brand: {
            ...shcuWebsite.specification.brand,
            primaryColor: 'url(evil)',
          },
        },
      }),
    /Invalid color/,
  );
});

void test('exact declared asset identity is preserved without claiming verification', () => {
  const asset = {
    assetId: '11111111-1111-4111-8111-111111111111',
    sha256: 'a'.repeat(64),
    purpose: 'hero',
    alt: 'Synthetic demonstration image',
  };
  const input = {
    ...shcuWebsite,
    specification: { ...shcuWebsite.specification, media: [asset] },
  };
  const result = compileAdultLearningWebsite(input);
  assert.deepEqual(result.assets, [asset]);
  assert.equal(result.requiresPublicationReview, true);
  assert.throws(
    () =>
      compileAdultLearningWebsite({
        ...input,
        specification: { ...input.specification, media: [asset, asset] },
      }),
    /Duplicate media purpose/,
  );
  assert.throws(
    () =>
      compileAdultLearningWebsite({
        ...input,
        specification: {
          ...input.specification,
          media: [{ ...asset, sha256: 'bad' }],
        },
      }),
    /Invalid digest/,
  );
});

void test('duplicate program destinations and unbounded lists are rejected', () => {
  const program = shcuWebsite.specification.programs[0];
  assert.throws(
    () =>
      compileAdultLearningWebsite({
        ...shcuWebsite,
        specification: {
          ...shcuWebsite.specification,
          programs: [program, program],
        },
      }),
    /Duplicate program slug/,
  );
  assert.throws(
    () =>
      compileAdultLearningWebsite({
        ...shcuWebsite,
        specification: {
          ...shcuWebsite.specification,
          programs: Array(41).fill(program),
        },
      }),
    /Invalid list/,
  );
});

void test('incomplete draft reports missing fields without producing content', () => {
  const result = assessAdultLearningDraft({
    schemaVersion: 'website-1.0',
    specification: { template: 'adult-learning', name: 'Draft institution' },
  });
  assert.equal(result.canGenerate, false);
  assert.ok(result.missing.includes('headline'));
  assert.ok(result.missing.includes('brand.font'));
  assert.equal(result.operationAuthority, 'not-assessed');
  assert.equal(result.requiresPublicationReview, true);
  assert.equal(assessAdultLearningDraft(shcuWebsite).canGenerate, true);
});

void test('definition fingerprint changes with public content', () => {
  const first = compileAdultLearningWebsite(shcuWebsite);
  const changed = compileAdultLearningWebsite({
    ...shcuWebsite,
    specification: { ...shcuWebsite.specification, headline: 'New headline' },
  });
  assert.match(first.definitionSha256, /^[0-9a-f]{64}$/);
  assert.notEqual(first.definitionSha256, changed.definitionSha256);
});
