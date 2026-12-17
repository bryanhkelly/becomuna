import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectCurriculumManifest } from '../src/lib/curriculum-import-preview.js';

void test('inspects a local curriculum inventory without asserting import success', () => {
  const preview = inspectCurriculumManifest(
    JSON.stringify({
      schemaVersion: 'curriculum-plan/v1',
      title: 'Community learning',
      packageKey: 'community-learning',
      revision: 1,
      courses: [
        {
          title: 'Introduction',
          deliveryPlans: [{ sessions: [{}] }],
        },
        {
          title: 'Independent learning',
          deliveryPlans: [{ sessions: [] }],
        },
      ],
      modules: [{}],
      lessons: [{}],
      assets: [{}],
    }),
  );
  assert.equal(preview.courses.length, 2);
  assert.equal(preview.moduleCount, 1);
  assert.equal(preview.lessonCount, 1);
  assert.equal(preview.assetCount, 1);
  assert.equal(preview.sessionCount, 1);
  assert.throws(() => inspectCurriculumManifest('{}'), /curriculum-plan/);
  assert.throws(() => inspectCurriculumManifest('not json'));
});
