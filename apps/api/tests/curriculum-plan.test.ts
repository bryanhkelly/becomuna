import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateCurriculumPlan } from '../src/modules/programs/curriculum-plan.js';

function fixture() {
  const delivery = {
    key: 'onsite-plan',
    mode: 'onsite',
    sessions: [{ key: 's1', title: 'Session', minutes: 90, lessonKeys: ['l1'] }],
    requiredAssetKeys: ['slides'],
    optionalAssetKeys: ['video'],
  };
  return {
    schemaVersion: 'curriculum-plan/v1',
    packageKey: 'example',
    revision: 1,
    title: 'Example curriculum',
    modules: [{ key: 'm1', title: 'Module', lessonKeys: ['l1'] }],
    lessons: [
      {
        key: 'l1',
        title: 'Lesson',
        objectives: ['Explain the concept'],
        assetKeys: ['slides', 'video'],
      },
    ],
    assets: [
      { key: 'slides', title: 'Slides', kind: 'presentation' },
      { key: 'video', title: 'Video', kind: 'video' },
    ],
    courses: [
      {
        key: 'c1',
        title: 'Course',
        moduleKeys: ['m1'],
        deliveryPlans: [delivery],
      },
      {
        key: 'c2',
        title: 'Second course',
        moduleKeys: ['m1'],
        deliveryPlans: [
          {
            key: 'self-paced',
            mode: 'self_paced',
            sessions: [],
            requiredAssetKeys: ['video'],
            optionalAssetKeys: ['slides'],
          },
        ],
      },
    ],
  };
}

test('validates shared lessons and distinct delivery requirements without content', () => {
  const plan = validateCurriculumPlan(fixture());
  assert.equal(plan.courses.length, 2);
  assert.equal(plan.lessons.length, 1);
  assert.equal(plan.assets.length, 2);
});

test('rejects duplicate stable keys and missing references', () => {
  const duplicate = fixture();
  duplicate.assets.push({ ...duplicate.assets[0]! });
  assert.throws(() => validateCurriculumPlan(duplicate), /Duplicate key/);
  const missing = fixture();
  missing.modules[0]!.lessonKeys.push('missing');
  assert.throws(() => validateCurriculumPlan(missing), /Unknown reference/);
});

test('rejects incompatible delivery requirements and live self-paced sessions', () => {
  const overlapping = fixture();
  overlapping.courses[0]!.deliveryPlans[0]!.optionalAssetKeys.push('slides');
  assert.throws(() => validateCurriculumPlan(overlapping), /both required/);
  const live = fixture();
  live.courses[0]!.deliveryPlans[0]!.mode = 'self_paced';
  assert.throws(() => validateCurriculumPlan(live), /cannot define live/);
});

test('rejects unsupported schema and untrusted extra fields', () => {
  assert.throws(() =>
    validateCurriculumPlan({ ...fixture(), schemaVersion: 'unknown' }),
  );
  assert.throws(() =>
    validateCurriculumPlan({ ...fixture(), publicationState: 'published' }),
  );
});
