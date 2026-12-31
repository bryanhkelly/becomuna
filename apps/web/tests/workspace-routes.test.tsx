import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { matchRoutes } from 'react-router-dom';
import ts from 'typescript';
import { childSections } from '../src/lib/family.js';
import { recordPath, type RecordRef } from '../src/lib/record-routes.js';

// Read the actual literal registry without evaluating its production API
// configuration or importing lazy page dependencies into this unit test.
const source = readFileSync(
  new URL('../src/workspace-routes.tsx', import.meta.url),
  'utf8',
);
const ast = ts.createSourceFile(
  'workspace-routes.tsx',
  source,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
const declaration = ast.statements
  .filter(ts.isVariableStatement)
  .flatMap((statement) => [...statement.declarationList.declarations])
  .find((item) => item.name.getText(ast) === 'workspaceRoutes');
assert.ok(declaration?.initializer);
assert.ok(ts.isArrayLiteralExpression(declaration.initializer));
const workspaceRoutes = declaration.initializer.elements.map((entry) => {
  assert.ok(ts.isObjectLiteralExpression(entry));
  const fields = entry.properties.filter(ts.isPropertyAssignment);
  const path = fields.find((field) => field.name.getText(ast) === 'path');
  const experience = fields.find(
    (field) => field.name.getText(ast) === 'experience',
  );
  assert.ok(path && ts.isStringLiteral(path.initializer));
  let guard: string | undefined;
  if (experience) {
    assert.ok(ts.isStringLiteral(experience.initializer));
    guard = experience.initializer.text;
  }
  const element = fields.find((field) => field.name.getText(ast) === 'element');
  const elementName =
    element && ts.isJsxSelfClosingElement(element.initializer)
      ? element.initializer.tagName.getText(ast)
      : undefined;
  return { path: path.initializer.text, experience: guard, elementName };
});

void test('authenticated route catalog has unique paths and a final fallback', () => {
  const paths = workspaceRoutes.map(({ path }) => path);
  assert.equal(new Set(paths).size, paths.length);
  assert.equal(paths.at(-1), '*');
  assert.equal(paths.filter((path) => path === '*').length, 1);
});

void test('workspace route catalog retains representative experience guards', () => {
  for (const [location, experience] of [
    ['/learning/classes/class-id', 'learner'],
    ['/family/classes/class-id/grades', 'family'],
    ['/teaching/classes/class-id/support/person-id', 'instructional'],
    ['/teaching', 'teacher'],
  ] as const) {
    const match = matchRoutes([...workspaceRoutes], location)?.at(-1);
    assert.equal(match?.route.experience, experience);
  }
});

void test('deep links and legacy redirects remain registered', () => {
  for (const location of [
    '/student/courses',
    '/guardian/health',
    '/class/class-id',
    '/organizations/org/operations/op/sites/site/launches/launch',
    '/organizations/org/sites/site/settings',
    '/organizations/org/settings',
    '/organizations/org/billing/invoice',
    '/calendar/personal/event',
    '/calendar/new',
    '/calendar/appointments/11111111-1111-4111-8111-111111111111',
    '/calendar/events/11111111-1111-4111-8111-111111111111',
  ]) {
    const match = matchRoutes([...workspaceRoutes], location)?.at(-1);
    assert.ok(match && match.route.path !== '*', location);
  }
});

void test('every retired family address opens the part that now holds it', () => {
  const target = (path: string) =>
    new RegExp(
      `path: '${path}',\\s*element: <Navigate to="([^"]+)" replace />`,
    ).exec(source)?.[1];
  for (const [retired, section] of [
    ['/family/attendance', 'attendance'],
    ['/guardian/attendance', 'attendance'],
    ['/family/records', 'transcripts'],
    ['/family/report-cards', 'report-cards'],
    ['/family/credentials', 'credentials'],
    ['/family/credential-delivery', 'released'],
    ['/family/records-transfer', 'transfer'],
    ['/family/course-changes', 'course-changes'],
    ['/family/health', 'health'],
    ['/family/field-trips', 'field-trips'],
  ] as const) {
    assert.ok(childSections.includes(section), section);
    assert.equal(target(retired), `/family?section=${section}`, retired);
  }
  for (const retired of ['/enrichment', '/family/enrichment'])
    assert.equal(target(retired), '/discover?show=seasonal', retired);
});

void test('the retired gradebook addresses open the Work queue', () => {
  for (const retired of ['/teaching/gradebook', '/teacher/gradebook'])
    assert.match(
      source,
      new RegExp(
        `path: '${retired}',\\s*element: <Navigate to="/work" replace />`,
      ),
    );
});

void test('every record address opens a registered page, not a redirect or the fallback', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const refs: RecordRef[] = [
    { kind: 'organization', organizationId: id },
    { kind: 'site', organizationId: id, siteId: id },
    { kind: 'person', organizationId: id, personId: id },
    { kind: 'class', classId: id },
    { kind: 'class', classId: id, view: { as: 'record' } },
    { kind: 'class', classId: id, view: { as: 'learner' } },
    { kind: 'class', classId: id, view: { as: 'teaching', tab: 'curriculum' } },
    { kind: 'class', classId: id, view: { as: 'family-grades' } },
    {
      kind: 'class',
      classId: id,
      view: { as: 'family-grades', learnerId: id },
    },
    { kind: 'session', occurrenceId: id },
    { kind: 'deployment', deploymentId: id },
    { kind: 'program', programId: id },
    {
      kind: 'program-enrollment',
      organizationId: id,
      personId: id,
      enrollmentId: id,
    },
    { kind: 'offering', deploymentId: id },
    { kind: 'event', eventId: id },
    { kind: 'personal-event', eventId: id },
    { kind: 'alert', alertId: id },
    { kind: 'campaign', organizationId: id, campaignId: id },
    { kind: 'invoice', organizationId: id, invoiceId: id },
    { kind: 'purchase', invoiceId: id },
    { kind: 'assignment', classId: id, assignmentId: id },
    { kind: 'assignment', classId: id, assignmentId: id, as: 'teaching' },
    { kind: 'conference', conferenceId: id },
    { kind: 'application', applicationId: id },
    { kind: 'own-application', deploymentId: id, personId: id },
    { kind: 'class-activity', classId: id, activityId: id },
    { kind: 'own-records' },
    { kind: 'conference-at', startsAt: '2026-12-30T10:00:00.000Z' },
    { kind: 'conversation', threadId: id },
    { kind: 'credential', credentialId: id },
    { kind: 'child-credential', credentialId: id, learnerId: id },
    { kind: 'child-records', learnerId: id },
    { kind: 'purchased-files' },
    { kind: 'site-documents', organizationId: id, siteId: id },
  ];
  const kinds = new Set(refs.map((ref) => ref.kind));
  assert.equal(kinds.size, 28, 'every record kind is covered');
  for (const ref of refs) {
    const location = recordPath(ref).split('?')[0] ?? '';
    const match = matchRoutes([...workspaceRoutes], location)?.at(-1);
    assert.ok(match && match.route.path !== '*', `${ref.kind}: ${location}`);
    assert.notEqual(match.route.elementName, 'Navigate', location);
  }
});

void test('record route parameters and view parameters are encoded exactly once', () => {
  assert.equal(
    recordPath({
      kind: 'person',
      organizationId: 'org/one',
      personId: 'person?one',
    }),
    '/organizations/org%2Fone/people/person%3Fone',
  );
  assert.equal(
    recordPath({
      kind: 'class',
      classId: 'class',
      view: { as: 'teaching', tab: 'a&b' },
    }),
    '/teaching/classes/class?view=a%26b',
  );
});
