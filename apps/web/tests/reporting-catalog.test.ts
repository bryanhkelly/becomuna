import assert from 'node:assert/strict';
import test from 'node:test';
import {
  primaryReportingDomains,
  relevantReports,
  reportCatalog,
  reportingLevel,
  type ReportingContext,
} from '../src/lib/reporting-catalog.js';

function context(
  capabilities: string[] = [],
  roles: string[] = [],
  organizationId: string | null = null,
): ReportingContext {
  return {
    actor: { personId: 'actor' },
    context: { grantKind: 'self', representedPersonId: 'actor' },
    workspace: {
      organizationId,
      operationId: null,
      siteId: null,
      siteScoped: false,
      roles,
      capabilities,
    },
  };
}

function keys(session: ReportingContext): string[] {
  return relevantReports(session).map((report) => report.key);
}

void test('personal reports are available without an institutional role', () => {
  assert.deepEqual(keys(context()), [
    'my-participation',
    'my-events',
    'my-calendar-period',
  ]);
  assert.equal(reportingLevel(context()), 'Personal account');
});

void test('learner relevance includes progress but not institutional results', () => {
  const session = context(['read_learner'], ['learner'], 'org');
  assert.ok(keys(session).includes('learning-progress'));
  assert.ok(!keys(session).includes('executive-scorecard'));
  assert.equal(primaryReportingDomains(session)[0], 'learning');
});

void test('teacher and facilitator have independent assigned-work reports', () => {
  const teacher = context([], ['teacher'], 'org');
  const facilitator = context([], ['room_facilitator'], 'org');
  assert.ok(keys(teacher).includes('teaching-assignments'));
  assert.ok(!keys(teacher).includes('facilitated-sessions'));
  assert.ok(keys(facilitator).includes('facilitated-sessions'));
  assert.ok(!keys(facilitator).includes('teaching-assignments'));
});

void test('delegated context does not inherit personal or staff reporting', () => {
  const session = context(
    [
      'read_learner',
      'guardian_relationship',
      'manage_organization',
      'read_finance',
    ],
    ['teacher'],
    'org',
  );
  session.context = { grantKind: 'guardian', representedPersonId: 'child' };
  assert.ok(keys(session).includes('learning-progress'));
  assert.ok(!keys(session).includes('my-participation'));
  assert.ok(!keys(session).includes('my-calendar-period'));
  assert.ok(!keys(session).includes('family-contexts'));
  assert.ok(!keys(session).includes('executive-scorecard'));
  assert.ok(!keys(session).includes('financial-performance'));
  assert.ok(!keys(session).includes('teaching-assignments'));
  assert.equal(reportingLevel(session), 'Represented person');
});

void test('organization, operation and site levels follow selected scope', () => {
  const session = context(['manage_organization'], [], 'org');
  assert.equal(primaryReportingDomains(session)[0], 'executive');
  assert.equal(reportingLevel(session), 'Organization workspace');
  session.workspace.operationId = 'operation';
  assert.equal(reportingLevel(session), 'Operation workspace');
  // A resolved placement site alone does not narrow an operation workspace.
  session.workspace.siteId = 'site';
  assert.equal(reportingLevel(session), 'Operation workspace');
  session.workspace.siteScoped = true;
  assert.equal(reportingLevel(session), 'Site workspace');
});

void test('finance relevance does not grant executive or support visibility', () => {
  const session = context(['read_finance'], [], 'org');
  assert.ok(keys(session).includes('financial-performance'));
  assert.ok(!keys(session).includes('executive-scorecard'));
  assert.ok(!keys(session).includes('support-outcomes'));
});

void test('catalog uses unique versioned definitions and explicit source readiness', () => {
  assert.equal(
    new Set(reportCatalog.map((report) => report.key)).size,
    reportCatalog.length,
  );
  for (const report of reportCatalog) {
    assert.equal(report.version, 1);
    assert.equal(Boolean(report.reader), Boolean(report.source));
    assert.ok(report.audiences.length);
  }
});

void test('connected learning records never become institutional measures', () => {
  const learner = context(['read_learner'], ['learner'], 'org');
  for (const key of [
    'class-assignments',
    'released-grades',
    'daily-attendance-records',
    'issued-transcripts',
  ]) {
    const report = relevantReports(learner).find((item) => item.key === key);
    assert.ok(report?.reader);
    assert.deepEqual(report.metrics, []);
  }
  const admin = context(['manage_organization'], [], 'org');
  assert.ok(!keys(admin).includes('released-grades'));
  assert.ok(!keys(admin).includes('issued-transcripts'));
});

void test('facilitator duties remain separate from learner records', () => {
  const facilitator = context([], ['room_facilitator'], 'org');
  assert.ok(keys(facilitator).includes('supervision-duties'));
  assert.ok(!keys(facilitator).includes('released-grades'));
  assert.ok(!keys(facilitator).includes('issued-transcripts'));
});

void test('instructional analytical reports follow current staff responsibility', () => {
  const teacher = context([], ['teacher'], 'org');
  const facilitator = context([], ['room_facilitator'], 'org');
  assert.ok(keys(teacher).includes('instructor-review'));
  assert.ok(!keys(teacher).includes('facilitator-period'));
  assert.ok(keys(facilitator).includes('facilitator-period'));
  assert.ok(!keys(facilitator).includes('instructor-review'));
  teacher.context = { grantKind: 'guardian', representedPersonId: 'child' };
  assert.ok(!keys(teacher).includes('instructor-review'));
});
