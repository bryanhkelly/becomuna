import assert from 'node:assert/strict';
import test from 'node:test';
import {
  lifecycleEntries,
  programEnrollmentGroups,
  type ProgramLifecycleEvent,
} from '../src/lib/enrollment-lifecycle.js';
import {
  requirementDefinition,
  requirementDraftErrors,
  requirementEvidence,
  requirementProgress,
  requirementTitle,
  unassignedRequirements,
  type LearningRequirement,
  type RequirementAssignment,
} from '../src/lib/learning-requirements.js';
import { recordPath } from '../src/lib/record-routes.js';

const version = '11111111-1111-4111-8111-111111111111';

function requirement(id: string, title?: string): LearningRequirement {
  return {
    requirementId: id,
    offeringVersionId: 'ov',
    courseVersionId: null,
    competencyVersionId: null,
    requiredCourseVersionId: version,
    refreshAfterDays: null,
    rule: title ? { title } : {},
    createdAt: '2026-12-01T00:00:00.000Z',
  };
}

function assignment(
  requirementId: string,
  state: RequirementAssignment['state'],
): RequirementAssignment {
  return {
    assignmentId: `a-${requirementId}-${state}`,
    enrollmentId: 'e',
    requirementId,
    assignedBy: null,
    dueAt: null,
    state,
    outcomeId: null,
    createdAt: '2026-12-01T00:00:00.000Z',
  };
}

void test('requirements are named from their rule, never from an id', () => {
  assert.equal(requirementTitle(requirement('r1', ' Safety ')), 'Safety');
  assert.equal(requirementTitle(requirement('r1')), 'Program requirement');
  assert.equal(requirementTitle(undefined), 'Program requirement');
  assert.equal(
    requirementEvidence({ ...requirement('r1'), refreshAfterDays: 365 }),
    'Course completion · Renew every 365 days',
  );
});

void test('progress counts met and waived, ignoring cancelled and expired', () => {
  const progress = requirementProgress([
    assignment('r1', 'satisfied'),
    assignment('r2', 'waived'),
    assignment('r3', 'assigned'),
    assignment('r4', 'cancelled'),
    assignment('r5', 'expired'),
  ]);
  assert.deepEqual(
    { met: progress.met, open: progress.open, total: progress.total },
    { met: 2, open: 1, total: 3 },
  );
  assert.equal(progress.summary, '1 requirement not yet met.');
  assert.equal(
    requirementProgress([]).summary,
    'No requirements are assigned to this enrollment.',
  );
});

void test('only requirements without a current assignment can be assigned', () => {
  const remaining = unassignedRequirements(
    [requirement('r1'), requirement('r2'), requirement('r3')],
    [assignment('r1', 'assigned'), assignment('r2', 'cancelled')],
  );
  assert.deepEqual(
    remaining.map((item) => item.requirementId),
    ['r2', 'r3'],
  );
});

void test('a requirement draft is validated and sent as one evidence kind', () => {
  const draft = {
    title: 'First aid',
    description: '',
    evidence: 'competency' as const,
    versionId: version,
    refreshAfterDays: '',
  };
  assert.deepEqual(requirementDraftErrors(draft), {});
  assert.deepEqual(requirementDefinition(draft), {
    competencyVersionId: version,
    rule: { title: 'First aid' },
  });
  assert.deepEqual(
    Object.keys(
      requirementDraftErrors({
        ...draft,
        title: ' ',
        versionId: 'x',
        refreshAfterDays: '0',
      }),
    ).sort(),
    ['refreshAfterDays', 'title', 'versionId'],
  );
});

void test('lifecycle history is newest first with readable titles', () => {
  const base: Omit<ProgramLifecycleEvent, 'eventId' | 'revision'> = {
    eventKind: 'created',
    state: 'active',
    startsAt: '2026-01-01T00:00:00.000Z',
    endsAt: null,
    recordedAt: '2026-01-01T00:00:00.000Z',
    actorContextId: null,
    previousEnrollmentId: null,
    admissionOfferId: null,
  };
  const entries = lifecycleEntries(
    [
      { ...base, eventId: 'e1', revision: 1 },
      {
        ...base,
        eventId: 'e2',
        revision: 2,
        eventKind: 'changed',
        state: 'withdrawn',
        recordedAt: '2026-02-01T00:00:00.000Z',
      },
    ],
    'Enrollment',
  );
  assert.deepEqual(
    entries.map((entry) => [entry.title, entry.status]),
    [
      ['Enrollment changed to withdrawn', 'Withdrawn'],
      ['Enrollment created', 'Active'],
    ],
  );
});

void test('placements group into program enrollments with class names', () => {
  const groups = programEnrollmentGroups(
    [
      {
        enrollmentId: 'e1',
        deploymentId: 'd1',
        classEnrollmentId: 'c1',
        classId: 'k1',
      },
      {
        enrollmentId: 'e1',
        deploymentId: 'd1',
        classEnrollmentId: 'c2',
        classId: 'k2',
      },
      {
        enrollmentId: 'e2',
        deploymentId: 'd2',
        classEnrollmentId: 'c3',
        classId: 'k3',
      },
    ],
    new Map([['k1', 'Algebra']]),
  );
  assert.equal(groups.length, 2);
  assert.deepEqual(
    groups[0]?.placements.map((item) => item.classTitle),
    ['Algebra', 'Class'],
  );
});

void test('a program enrollment opens on the person record Learning tab', () => {
  assert.equal(
    recordPath({
      kind: 'program-enrollment',
      organizationId: 'o',
      personId: 'p',
      enrollmentId: 'e',
    }),
    '/organizations/o/people/p?section=learning&enrollment=e',
  );
});
