import assert from 'node:assert/strict';
import test from 'node:test';
import { activityDetails } from '../src/lib/activity-details.js';

void test('activity content reads as labelled text and hides references', () => {
  assert.deepEqual(
    activityDetails({
      instructions: 'Read chapter one.',
      estimatedMinutes: 20,
      materials: ['Bible', 'Notebook'],
      link: 'https://example.org/reading',
      assetId: '5f0c3b7e-2f55-4c0e-9a51-7b1f6f1c2d3e',
      settings: { shuffle: true },
      required: true,
    }),
    [
      { label: 'Instructions', value: 'Read chapter one.' },
      { label: 'Estimated minutes', value: '20' },
      { label: 'Materials', value: 'Bible, Notebook' },
      {
        label: 'Link',
        value: 'https://example.org/reading',
        href: 'https://example.org/reading',
      },
    ],
  );
  assert.deepEqual(activityDetails({}), []);
  assert.deepEqual(activityDetails(null), []);
});
