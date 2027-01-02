import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createAskProviders } from '../../src/ask-assistant.js';
import { scriptedProviders } from './support/ask-providers.js';
import {
  accountMailbox,
  appointTeacher,
  approveLaunch,
  createAccount,
  createTeenager,
  enrollTeenager,
  foundSite,
  offerProgram,
  openClass,
  platformOperator,
} from './support/builders.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

void test(
  'as installed, nothing about a child reaches the provider, whoever asks',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const { calls, script, request } = scriptedProviders();
    const api = await startDisposableApi({
      database: 'becomuna_test_ask_children',
      app: {
        ...mailbox.options,
        askProviders: createAskProviders({ GLOO_API_KEY: 'one' }, request),
      },
    });
    try {
      const { client } = api;
      const as = (who: { credential?: string | null }) =>
        api.credentials.replace(who.credential ?? '');
      const site = await foundSite(api, mailbox, {
        email: 'admin@example.test',
        siteName: 'Harbor SHCU',
      });
      await approveLaunch(api, site, await platformOperator(api));
      const { organizationId, operationId } = site;
      const account = await createAccount(api, mailbox, {
        email: 'teacher@example.test',
        givenName: 'Tess',
        familyName: 'Hopper',
        purpose: 'personal',
      });
      const teacher = {
        credential: account.credential ?? '',
        personId: account.personId,
      };
      const family = await createTeenager(api, mailbox, {
        familyName: 'Lovelace',
        teenager: { email: 'learner@example.test', givenName: 'Lena' },
        parent: { email: 'guardian@example.test', givenName: 'Gwen' },
      });
      as(site);
      const { deploymentId } = await offerProgram(api, {
        operationId,
        title: 'SHCU foundations',
        key: 'ask-children',
      });
      const { classId } = await openClass(api, {
        deploymentId,
        title: 'Clay',
        key: 'ask-children',
      });
      await appointTeacher(api, {
        organizationId,
        operationId,
        classId,
        administrator: site,
        teacher,
      });
      await enrollTeenager(api, {
        family,
        administrator: site,
        organizationId,
        deploymentId,
        classId,
        key: 'ask-children',
        scope: { enrollment: true, learning: true },
      });
      assert.equal(
        api.database.read(
          `SELECT string_agg(concat_ws(' ', version, child_details), ',') FROM ask_settings`,
        ),
        '1 f',
        'nobody changed the settings',
      );

      const ask = (
        question: string,
        { organization = false, conversationId = '' } = {},
      ) =>
        client.POST('/api/v1/me/ask/questions', {
          ...(organization
            ? { headers: { 'X-Becomuna-Organization': organizationId } }
            : {}),
          body: {
            question,
            timeZone: 'America/New_York',
            idempotencyKey: randomUUID(),
            ...(conversationId ? { conversationId } : {}),
          },
        });
      script.read = [
        { source: 'work' },
        { source: 'learning' },
        { source: 'calendar', from: '2026-12-01', to: '2027-02-15' },
        { source: 'records', text: 'Lena' },
        { source: 'records', text: 'Lovelace' },
      ];

      // The learner may not ask at all.
      as(family.teenager);
      const own = await ask('What is due this week?');
      assert.equal(own.error?.code, 'adults_only');
      assert.equal(calls.length, 0);

      const askers = [
        { who: family.parent, organization: false },
        { who: teacher, organization: true },
        { who: site, organization: true },
      ];
      for (const { who, organization } of askers) {
        as(who);
        // Someone of unknown age gives a birth date before the first question.
        const { data: status } = await client.GET('/api/v1/me/ask');
        if (status?.access === 'birth_date_needed') {
          const dated = await client.PUT('/api/v1/me/birth-date', {
            body: { birthDate: '1985-02-03' },
          });
          assert.equal(dated.response.status, 200);
        }
        // The record is one they can see, so leaving it out is Ask's doing.
        const seen = await client.GET('/api/v1/me/record-search', {
          params: {
            query: {
              query: 'Lena',
              ...(organization ? { organizationId } : {}),
            },
          },
        });
        assert.match(JSON.stringify(seen.data ?? seen.error), /Lena/);
        // Typed: the question is stopped before anything is sent.
        const before: number = calls.length;
        for (const question of [
          'How is Lena doing?',
          'Lena’s attendance, please',
          'has lena lovelace handed in her work?',
          'Anything for Lovelace, Lena?',
        ]) {
          const { data, error } = await ask(question, { organization });
          assert.equal(
            data?.failure?.code,
            'names_a_child',
            JSON.stringify([question, who.personId, data, error]),
          );
        }
        assert.equal(calls.length, before);
        // Read: every source is asked, and nothing about her is in either request.
        const first = await ask('How are my learners doing?', { organization });
        assert.equal(first.data?.state, 'ready', JSON.stringify(first));
        const next = await ask('What should I do next?', {
          organization,
          conversationId: first.data?.conversationId ?? '',
        });
        assert.equal(next.data?.state, 'ready', JSON.stringify(next));
        const sent = calls.slice(before);
        assert.equal(sent.length, 4);
        assert.equal(sent.at(-1)?.sent.earlier.length, 1);
        assert.equal(sent.at(-1)?.sent.read?.length, 5);
        for (const { wire } of sent) {
          assert.doesNotMatch(wire, /lena/i);
          assert.ok(!wire.includes(family.teenager.personId));
          assert.doesNotMatch(wire, /learner@example/);
        }
        assert.doesNotMatch(JSON.stringify(next.data), /lena/i);
      }

      // An appointment that names her is not looked up for an action either.
      as(family.parent);
      const startsAt = new Date(Date.now() + 5 * 86_400_000);
      const made = await client.PUT('/api/v1/me/calendar/events/{eventId}', {
        params: { path: { eventId: randomUUID() } },
        body: {
          title: 'Dentist for Lena',
          startsAt: startsAt.toISOString(),
          endsAt: new Date(startsAt.getTime() + 3_600_000).toISOString(),
          timezone: 'America/New_York',
          inviteePersonIds: [],
        },
      });
      assert.equal(made.response.status, 200);
      script.read = [];
      script.action = { kind: 'cancel_appointment', day: null, extras: [] };
      script.about = ['Dentist for Lena'];
      const before = calls.length;
      const { data } = await ask('Cancel the dentist');
      assert.match(
        data?.answer?.blocks[0]?.text ?? '',
        /could not find that appointment/,
      );
      assert.equal(calls.length, before + 2);
      assert.equal(calls.at(-1)?.sent.read?.[0]?.partial, true);
      for (const { wire } of calls.slice(before))
        assert.doesNotMatch(wire, /lena/i);
    } finally {
      await api.close();
    }
  },
);
