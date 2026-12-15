import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hasWorkspaceExperience,
  type WorkspaceExperience,
} from '../src/workspace-experience.js';

void test('workspace experience retains existing role and capability rules', () => {
  const kinds: WorkspaceExperience[] = [
    'learner',
    'family',
    'instructional',
    'teacher',
    'scorer',
    'administrative',
  ];
  const cases = [
    {
      roles: ['Teacher'],
      capabilities: [],
      allowed: ['instructional', 'teacher', 'scorer'],
    },
    { roles: ['facilitator'], capabilities: [], allowed: ['instructional'] },
    {
      roles: ['registrar'],
      capabilities: ['read_learner'],
      allowed: ['learner', 'administrative'],
    },
    {
      roles: [],
      capabilities: ['guardian_relationship'],
      allowed: ['family'],
    },
    { roles: [], capabilities: [], allowed: [] },
  ];
  for (const { allowed, ...workspace } of cases) {
    assert.deepEqual(
      kinds.filter((kind) => hasWorkspaceExperience(workspace, kind)),
      allowed,
    );
  }
  assert.equal(hasWorkspaceExperience(undefined, 'learner'), false);
});
