import assert from 'node:assert/strict';
import test from 'node:test';
import { classConnections } from '../src/lib/class-connections.js';

void test('class pages connect to the existing learner, teaching and record routes', () => {
  const learner = classConnections('learner', 'class-1', {
    roles: ['learner'],
    capabilities: ['read_learner'],
  });
  assert.ok(
    learner.some((item) => item.href === '/learning/classroom-connect'),
  );
  assert.equal(
    learner.some((item) => item.href === '/learning/classes/class-1'),
    false,
  );
  const teacher = classConnections('teaching', 'class-1', {
    roles: ['teacher'],
    capabilities: ['read_learner'],
  });
  assert.ok(teacher.some((item) => item.href === '/facilitation'));
  assert.ok(teacher.some((item) => item.href === '/learning/classes/class-1'));
  assert.equal(
    teacher.some((item) => item.href === '/teaching/classes/class-1'),
    false,
  );
  const registrar = classConnections('record', 'class-1', {
    roles: ['registrar'],
    capabilities: ['write_enrollment'],
  });
  assert.deepEqual(
    registrar.map((item) => item.href),
    ['/enrollments?classId=class-1'],
  );
});
