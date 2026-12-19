import assert from 'node:assert/strict';
import test from 'node:test';
import {
  gatherPeople,
  relationshipLabel,
} from '../src/lib/my-people-presentation.js';

const person = (personId: string, relationship: string) => ({
  personId,
  givenName: 'Grace',
  familyName: 'Teacher',
  preferredName: null,
  relationship,
  context: null,
  messageClassId: null,
  shared: null,
});

void test('relationship codes read as words', () => {
  assert.equal(relationshipLabel('study_group_member'), 'Study group member');
  assert.equal(relationshipLabel('teacher'), 'Teacher');
  assert.equal(relationshipLabel('teaching_assistant'), 'Teaching assistant');
});

void test('a person in several circles is one person with each connection', () => {
  const circles = [
    {
      kind: 'class' as const,
      id: 'a',
      label: 'Writing',
      people: [person('grace', 'teacher')],
    },
    {
      kind: 'class' as const,
      id: 'b',
      label: 'Reading',
      people: [person('grace', 'teacher'), person('theo', 'classmate')],
    },
  ];
  const people = gatherPeople(circles);
  assert.deepEqual(
    people.map((item) => [
      item.personId,
      item.name,
      item.connections.map((connection) => connection.circle.label),
    ]),
    [
      ['grace', 'Grace Teacher', ['Writing', 'Reading']],
      ['theo', 'Grace Teacher', ['Reading']],
    ],
  );
});
