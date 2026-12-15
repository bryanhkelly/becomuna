import assert from 'node:assert/strict';
import test from 'node:test';
import {
  validateRequirementAdoption,
  type AuthorizedRequirementVersion,
  type RequirementAdoptionDraft,
} from '../src/modules/programs/requirement-adoption.js';

const catalog: AuthorizedRequirementVersion[] = [
  { id: 'readiness-v1', state: 'published' },
  { id: 'readiness-v2', state: 'published' },
  { id: 'course-a-v1', state: 'published' },
  { id: 'course-b-v1', state: 'published' },
  { id: 'orientation-v1', state: 'published' },
  { id: 'unpublished', state: 'draft' },
  { id: 'retired', state: 'retired' },
];

const draft: RequirementAdoptionDraft = {
  requirements: [
    {
      id: 'readiness',
      requirementVersionId: 'readiness-v1',
      stage: 'submission',
      participation: 'required',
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
      requirementVersionId: 'course-a-v1',
      stage: 'completion',
      participation: 'choice',
      dependsOn: ['orientation'],
    },
    {
      id: 'elective-b',
      requirementVersionId: 'course-b-v1',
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
      members: ['elective-a', 'elective-b'],
      minimum: 1,
      dependsOn: [],
    },
  ],
};

void test('PAP-01 validates pinned published requirement adoptions and choose-N', () => {
  const original = JSON.stringify(draft);
  assert.deepEqual(validateRequirementAdoption(draft, catalog), []);
  const next = {
    ...draft,
    requirements: draft.requirements.map((item) =>
      item.id === 'readiness'
        ? { ...item, requirementVersionId: 'readiness-v2' }
        : item,
    ),
  };
  assert.deepEqual(validateRequirementAdoption(next, catalog), []);
  assert.equal(JSON.stringify(draft), original);
  assert.equal(draft.requirements[0]?.requirementVersionId, 'readiness-v1');
});

void test('PAP-01 rejects draft, retired and unavailable version references', () => {
  for (const version of ['unpublished', 'retired', 'foreign-or-missing']) {
    const candidate = {
      ...draft,
      requirements: draft.requirements.map((item) =>
        item.id === 'readiness'
          ? { ...item, requirementVersionId: version }
          : item,
      ),
    };
    assert.deepEqual(validateRequirementAdoption(candidate, catalog), [
      { code: 'unavailable_version', nodeId: 'readiness' },
    ]);
  }
});

void test('PAP-01 rejects impossible or ambiguous choice groups', () => {
  const group = draft.groups[0]!;
  for (const groups of [
    [{ ...group, minimum: 3 }],
    [{ ...group, members: ['elective-a', 'elective-a'] }],
    [{ ...group, members: ['elective-a', 'readiness'] }],
    [{ ...group, members: ['elective-a', 'unknown'] }],
    [group, { ...group, id: 'duplicate-group' }],
    [],
  ]) {
    assert.ok(
      validateRequirementAdoption({ ...draft, groups }, catalog).some(
        (problem) => problem.code === 'invalid_group',
      ),
    );
  }
});

void test('PAP-01 rejects later, missing and optional prerequisite targets', () => {
  for (const target of ['orientation', 'missing', 'elective-a']) {
    const candidate = {
      ...draft,
      requirements: draft.requirements.map((item) =>
        item.id === 'readiness' ? { ...item, dependsOn: [target] } : item,
      ),
    };
    assert.ok(
      validateRequirementAdoption(candidate, catalog).some(
        (problem) => problem.code === 'invalid_dependency',
      ),
    );
  }
  const optional = {
    ...draft,
    requirements: draft.requirements.map((item) =>
      item.id === 'readiness'
        ? { ...item, participation: 'optional' as const }
        : item,
    ),
  };
  assert.deepEqual(validateRequirementAdoption(optional, catalog), [
    { code: 'invalid_dependency', nodeId: 'orientation' },
  ]);
});

void test('PAP-01 rejects indirect cycles including group membership edges', () => {
  const candidate = {
    ...draft,
    requirements: draft.requirements.map((item) =>
      item.id === 'elective-a' ? { ...item, dependsOn: ['electives'] } : item,
    ),
  };
  assert.ok(
    validateRequirementAdoption(candidate, catalog).some(
      (problem) => problem.code === 'dependency_cycle',
    ),
  );
});

void test('PAP-01 prevents double counting the same requirement version at one stage', () => {
  const candidate = {
    ...draft,
    requirements: [
      ...draft.requirements,
      {
        ...draft.requirements[0]!,
        id: 'readiness-again',
      },
    ],
  };
  assert.deepEqual(validateRequirementAdoption(candidate, catalog), [
    { code: 'duplicate_adoption', nodeId: 'readiness-again' },
  ]);
  const later = {
    ...candidate,
    requirements: candidate.requirements.map((item) =>
      item.id === 'readiness-again'
        ? { ...item, stage: 'completion' as const }
        : item,
    ),
  };
  assert.deepEqual(validateRequirementAdoption(later, catalog), []);
});

void test('PAP-01 accepts all/any groups and rejects extraneous minimums', () => {
  const group = draft.groups[0]!;
  for (const mode of ['all', 'any'] as const) {
    assert.deepEqual(
      validateRequirementAdoption(
        {
          ...draft,
          groups: [
            {
              id: group.id,
              stage: group.stage,
              members: group.members,
              dependsOn: group.dependsOn,
              mode,
            },
          ],
        },
        catalog,
      ),
      [],
    );
    assert.ok(
      validateRequirementAdoption(
        { ...draft, groups: [{ ...group, mode, minimum: 1 }] },
        catalog,
      ).some((problem) => problem.code === 'invalid_group'),
    );
  }
});
