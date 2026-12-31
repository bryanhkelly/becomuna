import assert from 'node:assert/strict';
import test from 'node:test';
import {
  messageRecordPath,
  readMessageRecord,
  recordMessageHref,
  type MessageRecord,
} from '../src/lib/message-records.js';

const id = '11111111-1111-4111-8111-111111111111';
const record = (value: Partial<MessageRecord>): MessageRecord => ({
  kind: 'assignment',
  id,
  title: 'Essay one',
  side: 'own',
  organizationId: 'org',
  classId: null,
  deploymentId: null,
  personId: null,
  ...value,
});

void test('The Messages address names a record of a known kind, or none', () => {
  assert.deepEqual(readMessageRecord(`assignment:${id}`), {
    kind: 'assignment',
    id,
  });
  for (const value of [
    null,
    '',
    id,
    'assignment',
    'assignment:1',
    `lesson:${id}`,
    `assignment:${id}:more`,
  ])
    assert.equal(readMessageRecord(value), undefined, String(value));
});

void test('A message link chooses the only person, or lets the reader choose', () => {
  const ref = { kind: 'assignment' as const, id };
  const one = recordMessageHref(ref, [{ personId: 'p1' }], 'c1') ?? '';
  assert.equal(one, `/messages?classId=c1&person=p1&about=assignment:${id}`);
  assert.deepEqual(
    readMessageRecord(new URLSearchParams(one.split('?')[1]).get('about')),
    ref,
  );
  assert.equal(
    recordMessageHref(ref, [{ personId: 'p1' }, { personId: 'p2' }]),
    `/messages?new=1&about=assignment:${id}`,
  );
  assert.equal(recordMessageHref(ref, []), undefined);
});

void test('Each reader opens the record on their own page', () => {
  const paths: [Partial<MessageRecord>, string][] = [
    [
      { classId: 'c1' },
      `/learning/classes/c1?view=assignments&assignment=${id}`,
    ],
    [
      { classId: 'c1', side: 'staff' },
      `/teaching/classes/c1?view=assignments&assignment=${id}`,
    ],
    [
      { classId: 'c1', side: 'family', personId: 'p1' },
      '/family/classes/c1/grades?learnerId=p1',
    ],
    [
      { kind: 'application', deploymentId: 'd1', personId: 'p1' },
      '/discover/d1?personId=p1',
    ],
    [{ kind: 'application', side: 'staff' }, `/enrollments?application=${id}`],
    [{ kind: 'invoice' }, `/me/purchases/${id}`],
    [{ kind: 'invoice', side: 'staff' }, `/organizations/org/billing/${id}`],
    [{ kind: 'conference' }, `/conferences?conference=${id}`],
  ];
  for (const [value, path] of paths)
    assert.equal(messageRecordPath(record(value)), path);
});
