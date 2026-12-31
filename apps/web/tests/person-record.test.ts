import assert from 'node:assert/strict';
import test from 'node:test';
import {
  authorityAreas,
  currentClassCount,
  staffAssignmentPhase,
  auditSummary,
  daysUntil,
  guardianFeaturesApply,
  personRecordHref,
  personTimeline,
  toCsv,
  type PersonDetails,
  personRecordTabs,
  enrollmentRole,
  enrollmentState,
  personRoleSummary,
  personStatus,
  type PersonRecord,
} from '../src/lib/person-record.js';
import { personRecordLinks } from '../src/lib/person-record-links.js';
import {
  canChangeClassPlacement,
  currentLearnerClassCount,
  hasAcademicPath,
  learnerCredentialStatus,
  learnerWorkspaceAccess,
  placementCreditSummary,
} from '../src/lib/learner-record.js';
import {
  classStaffingDraftKey,
  classStaffingPath,
  personTeachingPath,
  staffHandoffSelection,
} from '../src/lib/class-staffing.js';

const instant = '2026-12-01T00:00:00.000Z';

function record(overrides: Partial<PersonRecord> = {}): PersonRecord {
  return {
    personId: 'person-1',
    organizationId: 'org-1',
    givenName: 'Ada',
    familyName: 'Lovelace',
    preferredName: null,
    status: 'active',
    createdAt: instant,
    canManage: true,
    email: 'ada@example.test',
    account: { accountId: 'account-1', status: 'active', disabledAt: null },
    roles: [],
    guardians: [],
    dependents: [],
    operationStaff: [],
    classStaff: [],
    programEnrollments: [],
    classEnrollments: [],
    academicRecords: [],
    operationProfiles: [],
    activity: [],
    ...overrides,
  };
}

function role(
  roleCode: string,
  state: PersonRecord['roles'][number]['state'] = 'active',
) {
  return {
    assignmentId: `${roleCode}-${state}`,
    roleCode,
    scopeKind: 'organization',
    scopeId: 'org-1',
    state,
    createdAt: instant,
    validFrom: state === 'pending' ? null : instant,
    validTo: null,
    revokedAt: state === 'revoked' ? instant : null,
  };
}

void test('one person with several roles shows every applicable section once', () => {
  const person = record({
    roles: [role('teacher'), role('learner'), role('guardian', 'pending')],
  });
  assert.deepEqual(personRecordTabs(person), [
    'access',
    'teaching',
    'learning',
    'documents',
    'schedule',
    'relationships',
    'activity',
  ]);
  assert.equal(personRoleSummary(person), 'Teacher, learner, guardian');
});

void test('a learner record shows Support where the workspace reads support', () => {
  const learner = record({ roles: [role('learner')] });
  assert.ok(personRecordTabs(learner, { support: true }).includes('support'));
  assert.ok(!personRecordTabs(learner).includes('support'));
  const teacher = record({ roles: [role('teacher')] });
  assert.ok(!personRecordTabs(teacher, { support: true }).includes('support'));
});

void test('revoked roles do not open teaching or learning sections', () => {
  const person = record({
    roles: [role('teacher', 'revoked'), role('learner', 'revoked')],
  });
  assert.deepEqual(personRecordTabs(person), [
    'access',
    'documents',
    'schedule',
    'relationships',
    'activity',
  ]);
  assert.equal(
    personRoleSummary(person),
    'No current role in this organization',
  );
  assert.deepEqual(personStatus(person), {
    label: 'No current role',
    tone: 'neutral',
  });
});

void test('existing records keep a section open after the role ends', () => {
  const person = record({
    classEnrollments: [
      {
        classEnrollmentId: 'placement-1',
        enrollmentId: 'enrollment-1',
        classId: 'class-1',
        classTitle: 'Algebra',
        classState: 'active',
        deliveryMode: 'in_person',
        classStartsAt: null,
        classEndsAt: null,
        deploymentId: 'deployment-1',
        operationId: 'operation-1',
        state: 'completed',
        creditMode: 'credit',
        createdAt: instant,
        startsAt: instant,
        endsAt: null,
      },
    ],
  });
  assert.ok(personRecordTabs(person).includes('learning'));
});

void test('status distinguishes invited, disabled and active people', () => {
  assert.equal(
    personStatus(record({ roles: [role('learner', 'pending')] })).label,
    'Invited',
  );
  assert.equal(
    personStatus(
      record({
        roles: [role('learner')],
        account: { accountId: 'a', status: 'disabled', disabledAt: instant },
      }),
    ).label,
    'Access disabled',
  );
  assert.equal(
    personStatus(record({ roles: [role('teacher')] })).tone,
    'success',
  );
});

void test('guardian authority areas are named in plain language', () => {
  assert.equal(
    authorityAreas({ learning: true, gradebook: true, health: false }),
    'Learning progress, Grades',
  );
  assert.equal(authorityAreas({}), 'No areas');
});

void test('rosters open the person record only for directory readers', () => {
  assert.equal(
    personRecordHref('org 1', 'person/1'),
    '/organizations/org%201/people/person%2F1',
  );
  assert.deepEqual(
    personRecordLinks({ personId: 'person-1', organizationId: 'org-1' })[0],
    { href: '/organizations/org-1/people/person-1', label: 'Person record' },
  );
  assert.equal(
    personRecordLinks({ personId: 'person-1' }).some(
      (link) => link.label === 'Person record',
    ),
    false,
  );
});

function details(overrides: Partial<PersonDetails> = {}): PersonDetails {
  return {
    adult: null,
    teachingLoad: [],
    classAge: [],
    collectors: null,
    custodyHold: null,
    communication: null,
    audit: null,
    admissions: null,
    purchases: null,
    invoices: null,
    credentials: null,
    qualifications: null,
    canOffboard: false,
    canRecordQualifications: false,
    canAddGuardian: false,
    ...overrides,
  };
}

void test('the timeline merges record history and audited changes, newest first', () => {
  const timeline = personTimeline(
    [
      {
        occurredAt: '2026-12-01T00:00:00.000Z',
        kind: 'role',
        recordId: 'role-1',
        summary: 'Teacher role assigned',
      },
    ],
    [
      {
        auditId: 'audit-1',
        occurredAt: '2026-12-03T00:00:00.000Z',
        action: 'role_assignment_end_set',
        objectType: 'role_assignment',
        objectId: 'role-1',
        actorId: 'person-2',
        actorName: 'Rae Admin',
      },
      {
        auditId: 'audit-2',
        occurredAt: '2026-11-30T00:00:00.000Z',
        action: 'something_new',
        objectType: 'person',
        objectId: 'person-1',
        actorId: null,
        actorName: null,
      },
    ],
  );
  assert.deepEqual(
    timeline.map((entry) => [entry.summary, entry.audited]),
    [
      ['Role end date changed by Rae Admin', true],
      ['Teacher role assigned', false],
      ['Something new', true],
    ],
  );
  assert.deepEqual(personTimeline([], null), []);
});

void test('audit summaries name the change and who made it', () => {
  assert.equal(
    auditSummary({
      auditId: 'a',
      occurredAt: instant,
      action: 'person_offboarded',
      objectType: 'person',
      objectId: 'p',
      actorId: 'x',
      actorName: 'Rae Admin',
    }),
    'Offboarded from the organization by Rae Admin',
  );
});

void test('guardian features stay available unless the record shows an adult', () => {
  assert.equal(guardianFeaturesApply(undefined), true);
  assert.equal(guardianFeaturesApply(details()), true);
  assert.equal(guardianFeaturesApply(details({ adult: false })), true);
  assert.equal(guardianFeaturesApply(details({ adult: true })), false);
});

void test('days until counts whole days and goes negative once passed', () => {
  const now = Date.parse('2026-12-10T12:00:00.000Z');
  assert.equal(daysUntil('2026-12-20T12:00:00.000Z', now), 10);
  assert.equal(daysUntil('2026-12-10T18:00:00.000Z', now), 0);
  assert.equal(daysUntil('2026-12-09T12:00:00.000Z', now), -1);
});

void test('CSV output quotes separators and neutralizes spreadsheet formulas', () => {
  assert.equal(
    toCsv([
      ['Name', 'Note'],
      ['Lee, Ada', 'said "hi"'],
      ['=HYPERLINK("x")', '@cmd'],
      ['-1', 'plain'],
    ]),
    'Name,Note\r\n"Lee, Ada","said ""hi"""\r\n"\'=HYPERLINK(""x"")",\'@cmd\r\n\'-1,plain\r\n',
  );
});

void test('enrollment alone makes someone a learner here, until it ends', () => {
  const enrolled = (state: string, endsAt: string | null = null) =>
    [{ state, endsAt }] as unknown as PersonRecord['programEnrollments'];
  const now = record({ programEnrollments: enrolled('active') });
  assert.equal(personRoleSummary(now), 'Learner');
  assert.equal(personStatus(now).label, 'Enrolled');
  const left = record({ programEnrollments: enrolled('withdrawn') });
  assert.equal(personRoleSummary(left), 'Former learner');
  assert.equal(personStatus(left).label, 'Former learner');
  assert.equal(
    enrollmentState({
      programEnrollments: enrolled('active', '2020-01-01T00:00:00Z'),
    }),
    'former',
  );
  assert.equal(enrollmentState(record({})), null);
});

void test('a directory row says once that someone is a learner', () => {
  const learner = [{ roleCode: 'learner' }];
  assert.equal(
    enrollmentRole({ enrollmentState: 'enrolled', roles: learner }),
    null,
  );
  assert.equal(
    enrollmentRole({ enrollmentState: 'enrolled', roles: [] })?.role,
    'Learner',
  );
  assert.equal(
    enrollmentRole({ enrollmentState: 'former', roles: [] })?.state,
    'former',
  );
  assert.equal(
    enrollmentRole({
      enrollmentState: 'former',
      roles: [{ roleCode: 'teacher' }],
    }),
    null,
  );
});

function learnerWorkspace(
  capabilities: string[],
  overrides: {
    organizationId?: string;
    operationId?: string | null;
    siteScoped?: boolean;
    siteRunsOperation?: boolean;
    delegated?: boolean;
  } = {},
) {
  return {
    actor: { personId: 'staff' },
    context: {
      grantKind: overrides.delegated ? 'guardian' : 'self',
      representedPersonId: overrides.delegated ? 'learner' : 'staff',
    },
    workspace: {
      organizationId: overrides.organizationId ?? 'org-1',
      operationId:
        overrides.operationId === undefined
          ? 'operation-1'
          : overrides.operationId,
      siteScoped: overrides.siteScoped ?? false,
      siteRunsOperation: overrides.siteRunsOperation ?? false,
      capabilities,
    },
  };
}

void test('learner administration derives from the effective personal workspace, never from readable records', () => {
  const placement = { operationId: 'operation-1', state: 'active' };
  const reader = learnerWorkspaceAccess(
    'org-1',
    learnerWorkspace(['read_academic_record', 'read_attendance']),
  );
  assert.equal(reader.enrollment, false);
  assert.equal(reader.academic, true);
  assert.equal(reader.attendance, true);
  assert.equal(canChangeClassPlacement(reader, placement), false);
  const registrar = learnerWorkspaceAccess(
    'org-1',
    learnerWorkspace(['write_enrollment']),
  );
  assert.equal(registrar.enrollment, true);
  assert.equal(registrar.programEnrollment, true);
  assert.equal(canChangeClassPlacement(registrar, placement), true);
  assert.equal(
    canChangeClassPlacement(registrar, {
      ...placement,
      operationId: 'operation-2',
    }),
    false,
  );
  assert.equal(
    canChangeClassPlacement(registrar, { ...placement, state: 'completed' }),
    false,
  );
  for (const scope of [
    { organizationId: 'org-2' },
    { operationId: null },
    { delegated: true },
  ]) {
    const denied = learnerWorkspaceAccess(
      'org-1',
      learnerWorkspace(['write_enrollment', 'read_academic_record'], scope),
    );
    assert.equal(denied.enrollment, false);
    assert.equal(denied.academic, false);
  }
  const site = learnerWorkspaceAccess(
    'org-1',
    learnerWorkspace(
      ['write_enrollment', 'read_academic_record', 'read_attendance'],
      { siteScoped: true },
    ),
  );
  assert.equal(site.enrollment, true);
  assert.equal(site.programEnrollment, false);
  assert.equal(site.attendance, false);
  assert.equal(site.academic, false);
  // A site leader's program that runs only at their site.
  const leader = learnerWorkspaceAccess(
    'org-1',
    learnerWorkspace(
      ['write_enrollment', 'read_academic_record', 'read_attendance'],
      { siteScoped: true, siteRunsOperation: true },
    ),
  );
  assert.equal(leader.programEnrollment, true);
  assert.equal(leader.attendance, true);
  assert.equal(leader.academic, true);
  assert.equal(learnerWorkspaceAccess('org-1', undefined).enrollment, false);
});

void test('applicant-only and credential-only records retain Learning without an academic identity', () => {
  assert.ok(
    personRecordTabs(record(), {
      details: details({
        admissions: [
          {
            applicationId: 'application-1',
            deploymentId: 'deployment-1',
            deploymentName: 'Adult workforce program',
            state: 'submitted',
            submittedAt: instant,
            decision: null,
            offerState: null,
          },
        ],
      }),
    }).includes('learning'),
  );
  assert.ok(
    personRecordTabs(record(), {
      details: details({
        credentials: [
          {
            issuanceId: 'issued-1',
            title: 'Digital skills badge',
            issuedAt: instant,
            expiresAt: null,
            revokedAt: null,
            timeZone: null,
            verificationCode: 'verification-1',
          },
        ],
      }),
    }).includes('learning'),
  );
  assert.equal(
    personRecordTabs(record(), { details: details() }).includes('learning'),
    false,
  );
});

function classPlacement(
  overrides: Partial<PersonRecord['classEnrollments'][number]> = {},
): PersonRecord['classEnrollments'][number] {
  return {
    classEnrollmentId: 'placement-1',
    enrollmentId: 'enrollment-1',
    classId: 'class-1',
    classTitle: 'Digital skills',
    classState: 'active',
    deliveryMode: 'onsite',
    classStartsAt: null,
    classEndsAt: null,
    deploymentId: 'deployment-1',
    operationId: 'operation-1',
    state: 'active',
    creditMode: 'noncredit',
    createdAt: instant,
    startsAt: instant,
    endsAt: null,
    ...overrides,
  };
}

void test('academic paths follow credit placements or actual institutional records, not age or badge recognition', () => {
  const access = learnerWorkspaceAccess(
    'org-1',
    learnerWorkspace(['read_academic_record']),
  );
  const noncredit = classPlacement();
  const credit = classPlacement({ classId: 'class-2', creditMode: 'credit' });
  assert.equal(placementCreditSummary([]), null);
  assert.equal(placementCreditSummary([noncredit]), 'Noncredit classes');
  assert.equal(placementCreditSummary([credit]), 'Credit classes');
  assert.equal(
    placementCreditSummary([noncredit, credit]),
    'Credit and noncredit classes',
  );
  assert.equal(
    hasAcademicPath(record({ classEnrollments: [noncredit] }), access),
    false,
  );
  assert.equal(
    hasAcademicPath(record({ classEnrollments: [noncredit, credit] }), access),
    true,
  );
  assert.equal(
    hasAcademicPath(
      record({
        classEnrollments: [
          classPlacement({ creditMode: 'credit', operationId: 'operation-2' }),
        ],
      }),
      access,
    ),
    false,
  );
  assert.equal(
    hasAcademicPath(
      record({
        academicRecords: [
          {
            academicStudentId: 'student-1',
            studentNumber: '0001',
            status: 'active',
            createdAt: instant,
          },
        ],
      }),
      access,
    ),
    true,
  );
  assert.equal(
    hasAcademicPath(
      record({ classEnrollments: [credit] }),
      learnerWorkspaceAccess('org-1', learnerWorkspace(['write_enrollment'])),
    ),
    false,
  );
});

void test('current class count excludes history, future and duplicate placement records', () => {
  const now = Date.parse('2026-12-20T00:00:00Z');
  assert.equal(
    currentLearnerClassCount(
      [
        classPlacement(),
        classPlacement({ classEnrollmentId: 'duplicate-placement' }),
        classPlacement({
          classId: 'class-2',
          creditMode: 'credit',
          classState: 'planned',
        }),
        classPlacement({ classId: 'future', startsAt: '2026-12-21T00:00:00Z' }),
        classPlacement({ classId: 'ended', endsAt: '2026-12-20T00:00:00Z' }),
        classPlacement({ classId: 'completed', state: 'completed' }),
        classPlacement({ classId: 'withdrawn', state: 'withdrawn' }),
        classPlacement({ classId: 'cancelled', classState: 'cancelled' }),
        classPlacement({ classId: 'finished-class', classState: 'completed' }),
      ],
      now,
    ),
    2,
  );
});

void test('issued recognition distinguishes valid, expired and revoked awards', () => {
  const now = Date.parse(instant);
  assert.equal(
    learnerCredentialStatus({ expiresAt: null, revokedAt: null }, now).label,
    'Issued',
  );
  assert.equal(
    learnerCredentialStatus(
      { expiresAt: '2026-12-02T00:00:00Z', revokedAt: null },
      now,
    ).label,
    'Issued',
  );
  assert.equal(
    learnerCredentialStatus({ expiresAt: instant, revokedAt: null }, now).label,
    'Expired',
  );
  assert.equal(
    learnerCredentialStatus({ expiresAt: instant, revokedAt: instant }, now)
      .label,
    'Revoked',
  );
  assert.equal(
    learnerCredentialStatus({ expiresAt: 'invalid', revokedAt: null }, now)
      .label,
    'Expiry unknown',
  );
});

void test('class staffing resolves only the exact person in the authorized organization', () => {
  const teacher = record({ preferredName: 'Ada' });
  assert.deepEqual(staffHandoffSelection('org-1', 'person-1', teacher), {
    personId: 'person-1',
    label: 'Ada Lovelace',
  });
  assert.equal(staffHandoffSelection('org-1', 'person-2', teacher), null);
  assert.equal(staffHandoffSelection('org-2', 'person-1', teacher), null);
  assert.equal(staffHandoffSelection('org-1', '', teacher), null);
  assert.equal(staffHandoffSelection('org-1', 'person-1', null), null);
  assert.equal(staffHandoffSelection('org-1', 'person-1', undefined), null);
});

void test('class staffing drafts are isolated by workspace, class, handoff and resolved identity', () => {
  const initial = classStaffingDraftKey(
    'scope-1',
    'class-1',
    'person-1',
    'person-1',
  );
  assert.equal(
    classStaffingDraftKey('scope-1', 'class-1', 'person-1', 'person-1'),
    initial,
  );
  assert.notEqual(
    classStaffingDraftKey('scope-2', 'class-1', 'person-1', 'person-1'),
    initial,
  );
  assert.notEqual(
    classStaffingDraftKey('scope-1', 'class-2', 'person-1', 'person-1'),
    initial,
  );
  assert.notEqual(
    classStaffingDraftKey('scope-1', 'class-1', 'person-2', 'person-2'),
    initial,
  );
  assert.notEqual(classStaffingDraftKey('scope-1', 'class-1', '', ''), initial);
  assert.notEqual(
    classStaffingDraftKey('scope-1', 'class-1', 'person-1', ''),
    initial,
  );
});

void test('staffing and teaching links retain their exact record identity', () => {
  assert.equal(
    classStaffingPath('class/one', 'person + one'),
    '/classes/class%2Fone?staffPersonId=person%20%2B%20one#assign-staff',
  );
  assert.equal(
    personTeachingPath('org-1', 'person-1'),
    '/organizations/org-1/people/person-1?section=teaching',
  );
});

void test('teaching counts distinct current planned and active classes, not staff roles or history', () => {
  const now = Date.parse('2026-12-01T12:00:00Z');
  const current = {
    classId: 'class-1',
    classState: 'active',
    validFrom: '2026-12-01T00:00:00Z',
    validTo: null,
  };
  const items = [
    current,
    { ...current }, // the same person can teach and facilitate the same Class
    { ...current, classId: 'class-2', classState: 'planned' },
    { ...current, classId: 'class-3', classState: 'completed' },
    { ...current, classId: 'class-4', classState: 'cancelled' },
    { ...current, classId: 'class-5', validFrom: '2026-12-02T00:00:00Z' },
    { ...current, classId: 'class-6', validTo: '2026-12-01T12:00:00Z' },
    { ...current, classId: 'class-7', validFrom: 'invalid' },
  ];
  assert.equal(currentClassCount(items, now), 2);
  assert.equal(currentClassCount([], now), 0);
});

void test('staff assignment phase respects both validity boundaries', () => {
  const now = Date.parse('2026-12-01T12:00:00Z');
  const current = { validFrom: '2026-12-01T12:00:00Z', validTo: null };
  assert.equal(staffAssignmentPhase(current, now), 'current');
  assert.equal(
    staffAssignmentPhase(
      { ...current, validFrom: '2026-12-02T00:00:00Z' },
      now,
    ),
    'upcoming',
  );
  assert.equal(
    staffAssignmentPhase(
      { validFrom: '2026-11-30T00:00:00Z', validTo: '2026-12-01T12:00:00Z' },
      now,
    ),
    'ended',
  );
  assert.equal(
    staffAssignmentPhase({ ...current, validTo: '2026-12-02T00:00:00Z' }, now),
    'current',
  );
  assert.equal(
    staffAssignmentPhase({ ...current, validTo: '2026-12-01T12:00:00Z' }, now),
    'unknown',
  );
  assert.equal(
    staffAssignmentPhase({ ...current, validFrom: 'invalid' }, now),
    'unknown',
  );
});
