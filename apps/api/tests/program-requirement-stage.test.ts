import assert from 'node:assert/strict';
import test from 'node:test';
import type { RequirementAdoptionDraft } from '../src/modules/programs/requirement-adoption.js';
import {
  evaluateRequirementStage,
  type RequirementContext,
  type RequirementFinding,
} from '../src/modules/programs/requirement-stage.js';

const context: RequirementContext = {
  programVersionId: 'program-v1',
  personId: 'learner-a',
  subjectKind: 'application',
  subjectId: 'application-a',
};
const now = new Date('2026-12-14T12:00:00.000Z');
const definition: RequirementAdoptionDraft = {
  requirements: [
    {
      id: 'readiness',
      requirementVersionId: 'readiness-v1',
      stage: 'submission',
      participation: 'required',
      dependsOn: [],
    },
    {
      id: 'interview',
      requirementVersionId: 'interview-v1',
      stage: 'decision',
      participation: 'optional',
      dependsOn: [],
    },
    {
      id: 'orientation',
      requirementVersionId: 'orientation-v1',
      stage: 'start',
      participation: 'required',
      dependsOn: ['readiness'],
    },
    {
      id: 'elective-a',
      requirementVersionId: 'elective-a-v1',
      stage: 'completion',
      participation: 'choice',
      dependsOn: ['orientation'],
    },
    {
      id: 'elective-b',
      requirementVersionId: 'elective-b-v1',
      stage: 'completion',
      participation: 'choice',
      dependsOn: ['orientation'],
    },
  ],
  groups: [
    {
      id: 'electives',
      stage: 'completion',
      mode: 'choose_n',
      minimum: 1,
      members: ['elective-a', 'elective-b'],
      dependsOn: [],
    },
  ],
};

function finding(
  adoptionId: string,
  state: RequirementFinding['state'] = 'satisfied',
): RequirementFinding {
  return {
    ...context,
    adoptionId,
    requirementVersionId: adoptionId + '-v1',
    state,
    validUntil: null,
  };
}

void test('PAP stage gate distinguishes missing, pending and unmet evidence', () => {
  for (const [records, state] of [
    [[], 'missing'],
    [[finding('readiness', 'pending')], 'pending'],
    [[finding('readiness', 'unsatisfied')], 'not_met'],
  ] as const) {
    const result = evaluateRequirementStage(
      definition,
      context,
      'submission',
      records,
      now,
    );
    assert.equal(result.ready, false);
    assert.equal(result.invalid, false);
    assert.equal(result.items[0]?.state, state);
  }
});

void test('PAP optional and later requirements do not block an earlier transition', () => {
  const result = evaluateRequirementStage(
    definition,
    context,
    'decision',
    [finding('readiness')],
    now,
  );
  assert.equal(result.ready, true);
  assert.deepEqual(
    result.items.map((item) => item.id),
    ['readiness', 'interview'],
  );
  assert.equal(result.items[1]?.blocking, false);
});

void test('PAP earlier prerequisite and expiry block a later transition', () => {
  const expired = {
    ...finding('readiness'),
    validUntil: now.toISOString(),
  };
  const result = evaluateRequirementStage(
    definition,
    context,
    'start',
    [expired, finding('orientation')],
    now,
  );
  assert.equal(result.ready, false);
  assert.equal(result.items[0]?.state, 'expired');
  assert.equal(result.items[2]?.state, 'blocked');
});

void test('PAP verified waiver satisfies a requirement only within its validity', () => {
  const waived = {
    ...finding('readiness', 'waived'),
    validUntil: '2026-12-15T12:00:00Z',
  };
  assert.equal(
    evaluateRequirementStage(definition, context, 'submission', [waived], now)
      .ready,
    true,
  );
  assert.equal(
    evaluateRequirementStage(
      definition,
      context,
      'submission',
      [waived],
      new Date(waived.validUntil),
    ).ready,
    false,
  );
});

void test('PAP choose-N group counts only satisfied eligible members', () => {
  const base = [finding('readiness'), finding('orientation')];
  const incomplete = evaluateRequirementStage(
    definition,
    context,
    'completion',
    base,
    now,
  );
  assert.equal(incomplete.ready, false);
  assert.equal(incomplete.items.at(-1)?.state, 'pending');
  const complete = evaluateRequirementStage(
    definition,
    context,
    'completion',
    [...base, finding('elective-a')],
    now,
  );
  assert.equal(complete.ready, true);
  assert.equal(complete.items.at(-1)?.state, 'met');
});

void test('PAP foreign or ambiguous findings cannot satisfy a pinned requirement', () => {
  const correct = finding('readiness');
  for (const records of [
    [{ ...correct, personId: 'learner-b' }],
    [{ ...correct, programVersionId: 'program-v2' }],
    [{ ...correct, subjectId: 'application-b' }],
    [{ ...correct, subjectKind: 'enrollment' as const }],
    [{ ...correct, requirementVersionId: 'readiness-v2' }],
    [{ ...correct, validUntil: 'yesterday' }],
    [correct, correct],
  ]) {
    assert.deepEqual(
      evaluateRequirementStage(definition, context, 'submission', records, now),
      { ready: false, invalid: true, items: [] },
    );
  }
});

void test('PAP invalid historical graph is rejected rather than evaluated', () => {
  const broken = {
    ...definition,
    requirements: definition.requirements.map((item) =>
      item.id === 'readiness' ? { ...item, dependsOn: ['orientation'] } : item,
    ),
  };
  assert.equal(
    evaluateRequirementStage(
      broken,
      context,
      'submission',
      [finding('readiness')],
      now,
    ).invalid,
    true,
  );
});
