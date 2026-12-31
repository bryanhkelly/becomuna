import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DeploymentDetail } from '../src/lib/learner-data.js';
import type { ProgramAccess } from '../src/lib/program-access.js';
import {
  classWaitNote,
  programClass,
  programFacts,
  registrationSummary,
} from '../src/lib/program-entry.js';

const access = (
  policy: ProgramAccess['policy'],
  step: ProgramAccess['step'],
  extra: Partial<ProgramAccess> = {},
): ProgramAccess => ({
  policy,
  step,
  opensAt: null,
  closesAt: null,
  timeZone: 'America/Chicago',
  offerId: null,
  invitationToken: null,
  ...extra,
});
const program = {
  takesApplications: false,
  applicationsOpen: false,
  applicationDates: null,
};
const applying = {
  ...program,
  takesApplications: true,
  applicationsOpen: true,
};
const item: DeploymentDetail['classes'][number] = {
  id: 'c1',
  title: 'Leadership',
  state: 'active',
  deliveryMode: 'in_person',
  capacity: 24,
  sessionCount: 8,
  meetings: {
    timeZone: 'America/Chicago',
    startsAt: '2027-01-19T00:00:00.000Z',
    endsAt: '2027-03-09T01:30:00.000Z',
    nextStartsAt: null,
    sessions: 8,
    times: [{ weekday: 1, startTime: '18:00', endTime: '19:30', sessions: 8 }],
    timesComplete: true,
    places: [{ name: 'North Center', town: 'Springfield', address: null }],
  },
};

void test('each way into a program says its name and the next step', () => {
  const said = (
    of: typeof program,
    rule: Parameters<typeof access>[0],
    step: ProgramAccess['step'],
  ) => registrationSummary(of, access(rule, step));
  assert.equal(said(program, 'open', 'register').label, 'Open registration');
  assert.deepEqual(said(program, 'open', 'register').status, {
    label: 'Open',
    tone: 'success',
  });
  const apply = said(applying, 'admission', 'apply');
  assert.equal(apply.label, 'Apply first');
  assert.equal(apply.status?.label, 'Applications open');
  assert.equal(
    said(applying, 'approval', 'ask_for_place').label,
    'Approval needed',
  );
  assert.match(
    said(applying, 'approval', 'wait_for_decision').detail,
    /looking at your request/,
  );
  const invited = said(program, 'invitation', 'needs_invitation');
  assert.equal(invited.label, 'By invitation');
  assert.equal(invited.status, undefined);
  assert.equal(invited.action, undefined);
  assert.equal(
    registrationSummary(
      program,
      access('invitation', 'accept_invitation', { invitationToken: 't' }),
    ).action?.href,
    '/program-invitations/t',
  );
  // Without a chosen rule, a program that takes applications says so.
  assert.equal(registrationSummary(applying, null).label, 'Apply first');
  assert.equal(registrationSummary(program, null).label, 'Open registration');
});

void test('a class has a register link only for someone who may choose one', () => {
  assert.equal(
    classWaitNote(access('invitation', 'needs_invitation')),
    'By invitation only.',
  );
  assert.equal(classWaitNote(access('admission', 'register')), undefined);
  assert.equal(classWaitNote(null), undefined);
  const waiting = programClass(item, { note: 'By invitation only.' });
  assert.equal(waiting.registrationHref, undefined);
  assert.equal(waiting.registrationNote, 'By invitation only.');
  assert.equal(waiting.place, 'North Center, Springfield');
  assert.match(waiting.when ?? '', /^Jan 18, 2027 to Mar 8, 2027 · Mondays/);
  assert.equal(
    programClass(item, { href: '/register/c1' }).registrationHref,
    '/register/c1',
  );
});

void test('facts leave out what nobody recorded', () => {
  const offered = {
    startsAt: '2027-01-18T06:00:00.000Z',
    endsAt: null,
    timezone: 'America/Chicago',
    creditEligible: false,
    classes: [item, { ...item, id: 'c2' }],
  };
  assert.deepEqual(
    programFacts(offered, null, undefined).map((fact) => fact.label),
    ['Dates', 'Credit'],
  );
  assert.deepEqual(
    programFacts(
      { ...offered, classes: [item] },
      {
        organizationName: 'North',
        summary: null,
        ages: '18 and older',
        free: true,
      },
      undefined,
    ).map((fact) => fact.label),
    ['Dates', 'Meets', 'Place', 'Offered by', 'Ages', 'Price', 'Credit'],
  );
});
