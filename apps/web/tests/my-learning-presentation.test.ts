import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  LearningClass,
  PersonalClassPlacement,
} from '../src/lib/learner-data.js';
import {
  groupMyLearning,
  projectMyLearning,
} from '../src/lib/my-learning-presentation.js';

const course = (id: string): LearningClass => ({
  id,
  title: 'Class ' + id,
  state: 'completed',
  deliveryMode: 'self_paced',
  startsAt: null,
  endsAt: null,
});

const placement = (
  id: string,
  classId: string,
  state: string,
): PersonalClassPlacement => ({
  id,
  classId,
  kind: 'class',
  title: 'History ' + classId,
  state,
  creditMode: 'noncredit',
  deliveryMode: 'self_paced',
  operationId: 'operation',
  deploymentId: 'deployment',
  startsAt: null,
  endsAt: null,
});

void test('scoped classes and authoritative enrollment status remain distinct', () => {
  const result = projectMyLearning(
    { complete: true, items: [course('a'), course('b')] },
    {
      complete: true,
      items: [
        placement('one', 'a', 'active'),
        placement('two', 'b', 'completed'),
        placement('three', 'outside-scope', 'active'),
      ],
    },
  );
  assert.deepEqual(
    result.items.map((item) => [item.id, item.status.category]),
    [
      ['a', 'active'],
      ['b', 'completed'],
    ],
  );
  assert.equal(result.items[0]?.href, '/learning/classes/a');
});

void test('missing, repeated or incomplete history does not infer completion', () => {
  const classes = { complete: false, items: [course('a')] };
  const active = placement('one', 'a', 'active');
  for (const history of [
    undefined,
    { complete: false, items: [active] },
    { complete: true, items: [active, placement('two', 'a', 'completed')] },
  ]) {
    const result = projectMyLearning(classes, history);
    assert.equal(result.complete, false);
    assert.equal(result.items[0]?.status.category, 'other');
    assert.equal(
      result.items[0]?.status.label,
      'Enrollment status unavailable',
    );
  }
});

void test('learning sections put active classes first without inventing enrollment outcomes', () => {
  const result = projectMyLearning(
    {
      complete: true,
      items: [course('completed'), course('unknown'), course('active')],
    },
    {
      complete: true,
      items: [
        placement('one', 'active', 'active'),
        placement('two', 'completed', 'completed'),
      ],
    },
  );
  assert.deepEqual(
    groupMyLearning(result.items).map((group) => [
      group.category,
      group.items.map((item) => item.id),
    ]),
    [
      ['active', ['active']],
      ['completed', ['completed']],
      ['other', ['unknown']],
    ],
  );
});
