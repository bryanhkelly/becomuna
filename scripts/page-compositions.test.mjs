import assert from 'node:assert/strict';
import test from 'node:test';
import { pageCompositionFailures } from './page-compositions.mjs';

const exports = new Set(['ClassroomConnectPage', 'AccountSettingsPage']);
const canonical =
  "import { AccountSettingsPage as Layout } from '@becomuna/brentwood/pages';\n" +
  'export function Settings() { return <Layout />; }\n';
const assembled =
  "import { PageFrame } from '@becomuna/brentwood';\n" +
  'export function ClassroomConnectPage() { return <PageFrame />; }\n';

function check(pages, files, ceiling) {
  return pageCompositionFailures(
    { migrationCeiling: ceiling, pages },
    new Map(Object.entries(files)),
    exports,
  );
}

test('a canonical page renders its Brentwood page export', () => {
  assert.deepEqual(
    check(
      {
        'settings.tsx': {
          status: 'canonical',
          brentwood: 'AccountSettingsPage',
        },
      },
      { 'settings.tsx': canonical },
      0,
    ),
    [],
  );
  const failures = check(
    {
      'connect.tsx': { status: 'canonical', brentwood: 'ClassroomConnectPage' },
    },
    { 'connect.tsx': assembled },
    0,
  );
  assert.match(failures.join('\n'), /must import and render Brentwood/);
});

test('an import without rendering is not consumption', () => {
  const failures = check(
    {
      'settings.tsx': { status: 'canonical', brentwood: 'AccountSettingsPage' },
    },
    {
      'settings.tsx':
        "import { AccountSettingsPage } from '@becomuna/brentwood';\nvoid AccountSettingsPage;\n",
    },
    0,
  );
  assert.match(failures.join('\n'), /must import and render/);
});

test('a new route page must be canonical', () => {
  const failures = check({}, { 'new-page.tsx': assembled }, 0);
  assert.match(failures.join('\n'), /new route page must render a canonical/);
});

test('the migration ceiling only goes down', () => {
  const pending = {
    'connect.tsx': { status: 'pending', brentwood: 'ClassroomConnectPage' },
  };
  assert.deepEqual(check(pending, { 'connect.tsx': assembled }, 1), []);
  assert.match(
    check(pending, { 'connect.tsx': assembled }, 0).join('\n'),
    /ceiling is 0/,
  );
  assert.match(
    check(
      {
        'settings.tsx': {
          status: 'canonical',
          brentwood: 'AccountSettingsPage',
        },
      },
      { 'settings.tsx': canonical },
      1,
    ).join('\n'),
    /Lower migrationCeiling .* to 0/,
  );
});

test('an adopted page is recorded as canonical', () => {
  const failures = check(
    {
      'settings.tsx': { status: 'pending', brentwood: 'AccountSettingsPage' },
    },
    { 'settings.tsx': canonical },
    1,
  );
  assert.match(failures.join('\n'), /mark it canonical and lower/);
});

test('targets exist in the pinned archive and stale entries fail', () => {
  const failures = check(
    {
      'connect.tsx': { status: 'pending', brentwood: 'MissingPage' },
      'removed.tsx': { status: 'needs-brentwood-page' },
    },
    { 'connect.tsx': assembled },
    2,
  );
  assert.match(failures.join('\n'), /MissingPage is not a page export/);
  assert.match(failures.join('\n'), /lists missing page removed\.tsx/);
});

test('an exempt surface records why', () => {
  const failures = check(
    { 'public.tsx': { status: 'exempt' } },
    { 'public.tsx': assembled },
    0,
  );
  assert.match(failures.join('\n'), /records its reason/);
});

test('a page file may render several Brentwood page exports', () => {
  const both =
    "import { AccountSettingsPage, ClassroomConnectPage } from '@becomuna/brentwood';\n" +
    'export const A = () => <AccountSettingsPage />;\n';
  const failures = check(
    {
      'both.tsx': {
        status: 'canonical',
        brentwood: ['AccountSettingsPage', 'ClassroomConnectPage'],
      },
    },
    { 'both.tsx': both },
    0,
  );
  assert.deepEqual(failures, [
    'both.tsx: must import and render Brentwood ClassroomConnectPage',
  ]);
});
