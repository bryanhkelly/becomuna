import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checklistLabel,
  checklistStatus,
} from '../src/lib/application-checklist.js';
import { parseFamilyInvitees } from '../src/lib/family-invitations.js';
import {
  requestSubject,
  requestTextError,
  type LearnerRequest,
} from '../src/lib/learner-requests.js';
import {
  formatLevelLimits,
  parseLevelLimits,
} from '../src/lib/level-limits.js';

void test('families are read from typed lines or pasted columns', () => {
  assert.deepEqual(
    parseFamilyInvitees(
      'First name\tLast name\tEmail\nGrace\tHopper\tGrace@Example.test\n\nAda, Lovelace, ada@example.test',
    ),
    {
      people: [
        {
          givenName: 'Grace',
          familyName: 'Hopper',
          email: 'grace@example.test',
        },
        { givenName: 'Ada', familyName: 'Lovelace', email: 'ada@example.test' },
      ],
    },
  );
  const problem = (text: string) => {
    const parsed = parseFamilyInvitees(text);
    return 'error' in parsed ? parsed.error : '';
  };
  assert.match(problem(''), /at least one/);
  assert.match(problem('Grace, grace@example.test'), /first name, last name/);
  assert.match(problem('Grace, Hopper, not-an-address'), /first name/);
  assert.match(
    problem('A, B, a@example.test\nC, D, A@example.test'),
    /listed twice/,
  );
});

void test('seat limits read back exactly and refuse a repeated grade', () => {
  const items = [
    { level: 'Grade 4', seats: 20 },
    { level: 'K, half day', seats: 0 },
  ];
  assert.deepEqual(parseLevelLimits(formatLevelLimits(items)), { items });
  assert.deepEqual(parseLevelLimits(' \n'), { items: [] });
  assert.ok('error' in parseLevelLimits('Grade 4'));
  assert.ok('error' in parseLevelLimits('Grade 4, 2\ngrade 4, 3'));
});

void test('a step and a request say what they are about', () => {
  assert.equal(
    checklistLabel({ item: 'documents', status: 'todo', openCount: 2 }),
    'Documents checked (2 open)',
  );
  assert.equal(checklistStatus.waiting.label, 'With the school');
  const request = {
    kind: 'grade_review',
    itemTitle: null,
    recordField: null,
  } as LearnerRequest;
  assert.equal(requestSubject(request), 'Class grade');
  assert.equal(
    requestSubject({
      ...request,
      kind: 'record_correction',
      recordField: 'birth_date',
    }),
    'Birth date',
  );
  assert.ok(requestTextError('  '));
  assert.equal(requestTextError('Please check question 3.'), undefined);
});
