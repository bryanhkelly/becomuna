import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createAskProviders } from '../../src/ask-assistant.js';
import { scriptedProviders } from './support/ask-providers.js';
import {
  accountMailbox,
  createTeenager,
  foundSite,
  joinClass,
  offerProgram,
  openClass,
  platformOperator,
} from './support/builders.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

/**
 * Recorded before the skill list existed (df9c15180). A change here changes what
 * leaves Becomuna: make it on purpose.
 */
const whatIsSent = [
  {
    schema: 'ask-plan/v1',
    today: 'a date',
    timeZone: 'America/New_York',
    question: 'How are we doing?',
    earlier: [],
    taskDigest: 'digest',
  },
  {
    schema: 'ask-answer/v1',
    today: 'a day',
    timeZone: 'America/New_York',
    question: 'How are we doing?',
    earlier: [],
    read: [
      {
        source: 'learning',
        state: 'read',
        facts: {
          Classes: '1',
          'Classes active now': '1',
          'Classes completed': '0',
          'Work to hand in': '0',
          'Overdue work': '0',
          'Next sessions': '0',
          'Valid certificates and badges': '0',
          'Confirmed learning time in minutes': '0',
        },
        found: 1,
        partial: false,
        records: [
          {
            key: 'r1',
            what: 'Class the person learns in',
            title: 'Leading together',
            program: 'Community leadership',
            state: 'active',
            activitiesDone: '0',
            activities: '0',
            confirmedMinutes: '0',
            starts: 'a day',
            ends: 'a day',
            organization: 'Harbor Learning Center',
          },
        ],
      },
      {
        source: 'work',
        state: 'read',
        facts: {
          Overdue: '0',
          'Due today': '0',
          'Due later': '0',
          'Waiting without a date': '0',
        },
        found: 0,
        partial: false,
        records: [],
      },
      {
        source: 'calendar',
        state: 'read',
        facts: {},
        found: 1,
        partial: false,
        records: [
          {
            key: 'r2',
            what: 'Appointment',
            title: 'Dentist',
            starts: 'a moment',
            ends: 'a moment',
            reply: 'accepted',
          },
        ],
      },
      {
        source: 'records',
        state: 'read',
        facts: {},
        found: 1,
        partial: false,
        records: [
          {
            key: 'r3',
            what: 'The person’s child',
            title: 'Theo Rivers',
          },
        ],
      },
    ],
    taskDigest: 'digest',
  },
  {
    schema: 'ask-plan/v1',
    today: 'a date',
    timeZone: 'America/New_York',
    question: 'How are we doing?',
    earlier: [],
    taskDigest: 'digest',
  },
  {
    schema: 'ask-answer/v1',
    today: 'a day',
    timeZone: 'America/New_York',
    question: 'How are we doing?',
    earlier: [],
    read: [
      {
        source: 'work',
        state: 'read',
        facts: {
          Overdue: '0',
          'Due today': '0',
          'Due later': '0',
          'Waiting without a date': '1',
        },
        found: 1,
        partial: false,
        records: [
          {
            key: 'r1',
            what: 'Site to set up',
            title: 'Harbor SHCU',
            state: 'not started',
            when: 'waiting',
            organization: 'Harbor SHCU',
          },
        ],
      },
    ],
    taskDigest: 'digest',
  },
];

void test(
  'what the provider is sent is exactly this, for every kind of lookup',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const { calls, script, request } = scriptedProviders();
    const api = await startDisposableApi({
      database: 'becomuna_test_ask_sent',
      app: {
        ...mailbox.options,
        askProviders: createAskProviders({ GLOO_API_KEY: 'one' }, request),
      },
    });
    try {
      const { client } = api;
      const administrator = await platformOperator(api);
      api.credentials.replace(administrator.credential);
      const allowed = await client.PUT('/api/v1/platform/ask-settings', {
        body: { expectedVersion: 1, provider: 'gloo', childDetails: true },
      });
      assert.equal(allowed.response.status, 200);
      const { deploymentId } = await offerProgram(api, {
        operationId: 'f1000000-0000-4000-8000-000000000006',
        title: 'Community leadership',
        key: 'sent',
      });
      const { classId } = await openClass(api, {
        deploymentId,
        title: 'Leading together',
        key: 'sent',
      });
      const site = await foundSite(api, mailbox, {
        email: 'admin@example.test',
        siteName: 'Harbor SHCU',
      });
      const { parent } = await createTeenager(api, mailbox, {
        familyName: 'Rivers',
        teenager: { email: 'theo@example.test', givenName: 'Theo' },
        parent: { email: 'pia@example.test', givenName: 'Pia' },
      });
      api.credentials.replace(parent.credential);
      await joinClass(api, { classId, personId: parent.personId, key: 'pia' });
      const soon = (hours: number) =>
        new Date(Date.now() + (48 + hours) * 3_600_000).toISOString();
      const eventId = randomUUID();
      const made = await client.PUT('/api/v1/me/calendar/events/{eventId}', {
        params: { path: { eventId } },
        body: {
          title: 'Dentist',
          startsAt: soon(0),
          endsAt: soon(1),
          timezone: 'America/New_York',
          inviteePersonIds: [],
        },
      });
      assert.equal(made.response.status, 200, JSON.stringify(made.error));
      const day = (days: number) =>
        new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
      script.read = [
        { source: 'learning' },
        { source: 'work' },
        { source: 'calendar', from: day(-1), to: day(7) },
        { source: 'records', text: 'Rivers' },
      ];
      const ask = async (organizationId?: string) => {
        const { data, error } = await client.POST('/api/v1/me/ask/questions', {
          ...(organizationId
            ? { headers: { 'X-Becomuna-Organization': organizationId } }
            : {}),
          body: {
            question: 'How are we doing?',
            timeZone: 'America/New_York',
            idempotencyKey: randomUUID(),
          },
        });
        assert.equal(data?.state, 'ready', JSON.stringify(data ?? error));
      };
      await ask();
      // Someone with work waiting.
      api.credentials.replace(site.credential);
      const dated = await client.PUT('/api/v1/me/birth-date', {
        body: { birthDate: '1985-02-03' },
      });
      assert.equal(dated.response.status, 200);
      script.read = [{ source: 'work' }];
      await ask(site.organizationId);
      /** The days differ with each run; everything else is exact. */
      const sent = calls.map(
        ({ raw }) =>
          JSON.parse(
            raw
              .replace(/"taskDigest":"\w+"/, '"taskDigest":"digest"')
              .replace(
                /\w+day, \w+ \d+, \d{4}(?: at \d+:\d\d\s[AP]M)?/g,
                (when) => (when.includes(' at ') ? 'a moment' : 'a day'),
              )
              .replace(/\d{4}-\d\d-\d\d/g, 'a date'),
          ) as unknown,
      );
      // As text, so that the order and every name count too.
      assert.equal(
        JSON.stringify(sent, null, 1),
        JSON.stringify(whatIsSent, null, 1),
      );
    } finally {
      await api.close();
    }
  },
);
