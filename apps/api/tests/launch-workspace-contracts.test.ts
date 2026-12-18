import assert from 'node:assert/strict';
import test from 'node:test';
import {
  briefChangeProblems,
  briefFields,
  generationReadiness,
  workstreamKeys,
  type BriefField,
} from '../src/modules/launch/workspace-contracts.js';

const known = (value: unknown): BriefField => ({
  state: 'known',
  value,
  basis: 'user_confirmed',
});
const problemsFor = (path: string, field: BriefField) =>
  briefChangeProblems('website_brand', { set: { [path]: field }, clear: [] });

void test('every workstream has a bounded contract the database accepts', () => {
  assert.equal(workstreamKeys.length, 11);
  for (const key of workstreamKeys) {
    const entries = Object.entries(briefFields[key]);
    assert.ok(entries.some(([, definition]) => definition.required));
    assert.ok(entries.length <= 60);
    for (const [path, definition] of entries) {
      assert.match(
        path,
        /^[a-z][A-Za-z0-9]{0,39}(\.[a-z][A-Za-z0-9]{0,39}){1,2}$/,
      );
      assert.equal(definition.type === 'choice', Boolean(definition.options));
    }
  }
});

void test('typed values are checked per field', () => {
  const cases: [string, unknown, boolean][] = [
    ['institution.name', 'Harbor Institute', true],
    ['institution.name', '   ', false],
    ['institution.name', 42, false],
    ['institution.name', 'x'.repeat(201), false],
    ['institution.name', 'bad\0text', false],
    ['institution.name', 'bad\ud800text', false],
    ['institution.name', '🎓'.repeat(200), true],
    ['brand.primaryColor', '#1a2b3c', true],
    ['brand.primaryColor', 'red; background:url(x)', false],
    ['brand.typography', 'editorial', true],
    ['brand.typography', 'comic', false],
    ['programs.featured', ['Bookkeeping'], true],
    ['programs.featured', [], false],
    ['programs.featured', [{}], false],
  ];
  for (const [path, value, valid] of cases) {
    const problems = problemsFor(path, known(value));
    assert.equal(
      Object.keys(problems).length === 0,
      valid,
      `${path}: ${JSON.stringify(value)}`,
    );
  }
  const date = (value: string) =>
    briefChangeProblems('enrollment_registration', {
      set: { 'registration.opensOn': known(value) },
      clear: [],
    });
  assert.deepEqual(date('2028-02-29'), {});
  assert.ok(date('2027-02-29')['registration.opensOn']);
});

void test('unknown, conflicted and unsupported entries keep their shape', () => {
  assert.deepEqual(problemsFor('hero.headline', { state: 'unknown' }), {});
  assert.ok(
    problemsFor('hero.headline', { state: 'unknown', value: 'x' })[
      'hero.headline'
    ],
  );
  assert.deepEqual(
    problemsFor('hero.headline', {
      state: 'conflicted',
      alternatives: [{ value: 'A' }, { value: 'B' }],
    }),
    {},
  );
  assert.ok(
    problemsFor('hero.headline', {
      state: 'conflicted',
      alternatives: [{ value: 'A' }, { value: 7 }],
    })['hero.headline'],
  );
  assert.ok(
    problemsFor('hero.headline', {
      state: 'known',
      value: 'A',
      basis: 'source',
    })['hero.headline'],
  );
  assert.ok(problemsFor('program.title', known('A'))['program.title']);
  assert.ok(problemsFor('constructor', known('A'))['constructor']);
  assert.ok(
    briefChangeProblems('website_brand', { set: {}, clear: [] })['changes'],
  );
  assert.ok(
    briefChangeProblems('website_brand', {
      set: { 'hero.headline': known('A') },
      clear: ['hero.headline'],
    })['hero.headline'],
  );
});

void test('generation readiness separates missing, unresolved and undecided', () => {
  const fields: Record<string, BriefField> = {
    'transition.ownerRole': known('Site director'),
    'handoff.summary': { state: 'unknown' },
  };
  assert.deepEqual(
    generationReadiness('site_operations_transition', fields, []),
    {
      ready: false,
      missing: ['support.plan'],
      unresolved: ['handoff.summary'],
      undecided: ['transition.ownerRole'],
    },
  );
  const complete = {
    'transition.ownerRole': known('Site director'),
    'handoff.summary': known('Complete'),
    'support.plan': known('Weekly review'),
  };
  assert.equal(
    generationReadiness(
      'site_operations_transition',
      complete,
      Object.keys(complete),
    ).ready,
    true,
  );
});
