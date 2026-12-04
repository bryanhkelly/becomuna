import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyCensusMatch } from '../src/foundation/geographic-evidence.js';
import type { GeographicMatch } from '../src/foundation/geography.js';
import {
  projectQuestionnaire,
  type QuestionnaireDefinition,
} from '../../../packages/sdk/src/questionnaire.js';

const match: GeographicMatch = {
  source: 'us_census',
  benchmark: '4:Public_AR_Current',
  vintage: '4:Current_Current',
  retrievedAt: '2026-12-04T12:00:00.000Z',
  matchedAddress: 'Synthetic site',
  latitude: 38,
  longitude: -122,
  precision: 'address_range',
  areas: [
    { layer: 'Census Tracts', code: '06013000100', name: 'Tract' },
    { layer: 'Counties', code: '06013', name: 'County' },
    { layer: 'States', code: '06', name: 'State' },
  ],
};

void test('geographic candidates retain leading zeros and source identity', () => {
  const evidence = classifyCensusMatch(match);
  assert.equal(evidence.state, 'candidate');
  assert.equal(evidence.vintage, match.vintage);
  assert.deepEqual(
    evidence.areas.map((area) => area.code),
    ['06', '06013', '06013000100'],
  );
  assert.ok(evidence.areas.every((area) => area.namespace === 'us_census'));
  const incomplete = classifyCensusMatch({ ...match, areas: [] });
  assert.equal(incomplete.state, 'incomplete');
});

void test('conflicting geography is not returned as classification', () => {
  const conflict = classifyCensusMatch({
    ...match,
    areas: [...match.areas, { layer: 'States', code: '12', name: 'Other' }],
  });
  assert.equal(conflict.state, 'conflicting');
  assert.deepEqual(conflict.areas, []);
  const inconsistent = classifyCensusMatch({
    ...match,
    areas: [
      { layer: 'States', code: '06', name: 'State' },
      { layer: 'Counties', code: '12001', name: 'County' },
    ],
  });
  assert.equal(inconsistent.state, 'conflicting');
  assert.throws(() => classifyCensusMatch({ ...match, retrievedAt: 'bad' }));
});

const form: QuestionnaireDefinition = {
  versionId: 'fixture-version',
  questions: [
    {
      id: 'question-a',
      key: 'attendance',
      position: 1,
      prompt: 'Attending?',
      kind: 'boolean',
      required: true,
      configuration: {},
    },
    {
      id: 'question-b',
      key: 'details',
      position: 2,
      prompt: 'Details?',
      kind: 'text',
      required: true,
      configuration: {},
    },
  ],
  branches: [
    {
      id: 'branch',
      sourceId: 'question-a',
      targetId: 'question-b',
      predicate: { op: 'equals', value: true },
    },
  ],
};

void test('renderer-neutral definition can project without a survey identity', () => {
  const result = projectQuestionnaire(form, { 'question-a': false });
  assert.equal(result.complete, true);
  assert.equal(result.fields[1]?.visible, false);
  assert.deepEqual(result.answers, [
    { questionId: 'question-a', value: false },
  ]);
});

void test('questionnaire definition rejects duplicate keys and branch IDs', () => {
  const duplicateKeys = form.questions.map((question) => ({
    ...question,
    key: 'duplicate',
  }));
  assert.throws(() =>
    projectQuestionnaire({ ...form, questions: duplicateKeys }, {}),
  );
  const duplicateBranches = [...form.branches, ...form.branches];
  assert.throws(() =>
    projectQuestionnaire({ ...form, branches: duplicateBranches }, {}),
  );
});
