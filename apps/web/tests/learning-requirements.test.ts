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
  requirementTitle,
  type LearningRequirement,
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

void test('requirements are named from their rule, never from an id', () => {
  assert.equal(requirementTitle(requirement('r1', ' Safety ')), 'Safety');
  assert.equal(requirementTitle(requirement('r1')), 'Program requirement');
  assert.equal(requirementTitle(undefined), 'Program requirement');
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
