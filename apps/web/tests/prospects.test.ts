import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  prospectState,
  reachByProgram,
  sourceName,
} from '../src/lib/prospect-summary.js';
import { asksToSignIn, signInRequest } from '../src/lib/sign-in-request.js';
import { originOf, sharedProgramLink } from '../src/lib/visit-origin.js';

void test('a visit is credited to the link it came by, or the site before it', () => {
  assert.deepEqual(
    originOf(
      '?utm_source=Church%20bulletin&utm_campaign=Spring&token=x',
      'https://news.example/a?private=1',
      'app.example',
    ),
    {
      source: 'Church bulletin',
      campaign: 'Spring',
      referrer: 'news.example',
    },
  );
  // Another page of the web app is not a source, and a bad address is none.
  assert.deepEqual(originOf('', 'https://app.example/x', 'app.example'), {});
  assert.deepEqual(originOf('?utm_source=%20', 'not a url', 'app.example'), {});
  const shared = sharedProgramLink('https://app.example/public/programs/a', {
    source: ' Church bulletin ',
    campaign: '',
  });
  assert.equal(
    shared,
    'https://app.example/public/programs/a?utm_source=Church+bulletin',
  );
  assert.deepEqual(originOf(new URL(shared).search, '', 'app.example'), {
    source: 'Church bulletin',
  });
});

void test('only a link that means to sign in skips the public page', () => {
  assert.equal(asksToSignIn(signInRequest), true);
  for (const state of [null, undefined, 'signIn', {}, { signIn: 'yes' }])
    assert.equal(asksToSignIn(state), false);
});

void test('staff see what someone did before what was last recorded', () => {
  const state = (
    status: 'new' | 'closed',
    applied: boolean,
    enrolled: boolean,
  ) => prospectState({ status, applied, enrolled }).label;
  assert.equal(state('new', false, false), 'Not answered');
  assert.equal(state('closed', true, false), 'Applied');
  assert.equal(state('closed', true, true), 'Enrolled');
  assert.equal(state('closed', false, false), 'Closed');
});

void test('places add up to one line for each program', () => {
  const row = {
    programId: 'a',
    programTitle: 'A',
    known: true,
    source: 'flyer',
    medium: '',
    campaign: 'spring',
    visits: 2,
    asked: 1,
    applied: 1,
    enrolled: 0,
  };
  const unknown = { ...row, known: false, source: '', campaign: '', visits: 0 };
  assert.deepEqual(reachByProgram([row, unknown]), [
    {
      programId: 'a',
      programTitle: 'A',
      visits: 2,
      asked: 2,
      applied: 2,
      enrolled: 0,
    },
  ]);
  assert.equal(sourceName(row), 'flyer, spring');
  assert.equal(sourceName(unknown), 'Not recorded');
  assert.equal(sourceName({ ...unknown, known: true }), 'Came directly');
});
