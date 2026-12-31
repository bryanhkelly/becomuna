import assert from 'node:assert/strict';
import test from 'node:test';
import {
  credentialLine,
  pathwayGroups,
  pathwaySummary,
  progressDetail,
  setupDetail,
  setupGroups,
  stepDetail,
  stepLabel,
  type PathwayStep,
} from '../src/lib/program-pathway.js';

const step = (values: Partial<PathwayStep>): PathwayStep => ({
  assignmentId: 'a',
  requirementId: 'r',
  sectionId: null,
  title: 'Step',
  description: null,
  state: 'assigned',
  status: 'available',
  waitingFor: [],
  late: false,
  classId: null,
  classTitle: null,
  classStartsOn: null,
  classEndsOn: null,
  registrationOpen: false,
  dueOn: null,
  completedOn: null,
  ...values,
});

void test('a pathway reads as required steps, then each choice', () => {
  const pathway = {
    met: 2,
    needed: 4,
    complete: false,
    sections: [
      { sectionId: 's', title: 'Electives', choose: 1, met: 0, needed: 1 },
    ],
    steps: [
      step({ title: 'Foundations of Leadership', status: 'completed' }),
      step({ title: 'Media skills', sectionId: 's' }),
    ],
  };
  assert.equal(pathwaySummary(pathway), '2 of 4 requirements completed');
  assert.deepEqual(
    pathwayGroups(pathway).map((group) => [
      group.title,
      group.note,
      group.steps.length,
    ]),
    [
      ['Required', 'Complete all of these.', 1],
      ['Electives', 'Complete 1 of these.', 1],
    ],
  );
});

void test('a step says what is happening and what comes first', () => {
  assert.equal(stepLabel(step({ status: 'in_progress' })), 'In progress');
  assert.equal(
    stepLabel(step({ registrationOpen: true })),
    'Open for registration',
  );
  assert.equal(stepLabel(step({ status: 'waiting' })), 'Upcoming');
  assert.equal(
    stepLabel(step({ status: 'in_progress', late: true })),
    'Past due',
  );
  assert.equal(
    stepDetail(
      step({
        status: 'waiting',
        waitingFor: ['Emergency Preparedness'],
        dueOn: '2027-03-01',
      }),
    ),
    'After Emergency Preparedness · No class is open for registration yet · Due Mar 1, 2027',
  );
  assert.equal(
    stepDetail(
      step({
        classId: 'c',
        registrationOpen: true,
        classStartsOn: '2027-01-18',
      }),
    ),
    'Class starts Jan 18, 2027',
  );
});

void test('a choice already made advertises nothing', () => {
  assert.equal(
    stepDetail(step({ status: 'not_needed', classStartsOn: '2027-01-18' })),
    '',
  );
});

void test('an award says how it is earned until it is', () => {
  const award = {
    title: 'Certificate',
    kind: 'completion_certificate' as const,
    followsPathway: true,
    automatic: true,
    earnedOn: null,
  };
  assert.equal(
    credentialLine(award),
    'Certificate · Awarded when you finish this program',
  );
  assert.equal(
    credentialLine({ ...award, earnedOn: '2027-04-02' }),
    'Certificate · Earned Apr 2, 2027',
  );
});

void test('staff read progress and what a learner is late with', () => {
  assert.equal(
    progressDetail({
      enrollmentId: 'e',
      personId: 'p',
      givenName: 'Dana',
      familyName: 'Reyes',
      status: 'late',
      met: 1,
      needed: 4,
      lastCompletedOn: null,
      enrolledOn: '2027-01-18',
      currentTitle: 'Air health',
      lateTitle: 'Air health',
    }),
    '1 of 4 requirements completed · Past due: Air health · Enrolled Jan 18, 2027',
  );
});

void test('an author sees empty sections, too few choices and untaught courses', () => {
  const requirement = {
    requirementId: 'r2',
    title: 'Teaching',
    description: null,
    courseTitle: 'Teaching',
    metBy: 'course' as const,
    renewAfterDays: null,
    sectionId: 's',
    position: 0,
    after: ['r1'],
    classes: 0,
    inUse: false,
  };
  const groups = setupGroups({
    sections: [{ sectionId: 's', title: 'Electives', choose: 2, position: 0 }],
    requirements: [requirement],
  });
  assert.deepEqual(
    groups.map((group) => [group.title, group.requirements.length]),
    [
      ['Required of everyone', 0],
      ['Electives', 1],
    ],
  );
  assert.match(groups[1]?.note ?? '', /Add more/);
  assert.equal(
    setupDetail(requirement, new Map([['r1', 'Preparedness']])),
    'After Preparedness · No class teaches this yet',
  );
});
