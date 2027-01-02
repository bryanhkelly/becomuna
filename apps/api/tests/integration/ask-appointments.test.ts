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
  foundSite,
  offerProgram,
  openClass,
  platformOperator,
} from './support/builders.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

void test(
  'Ask offers to move, cancel and answer appointments, and does none of it',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const { calls, script, request } = scriptedProviders();
    const api = await startDisposableApi({
      database: 'becomuna_test_ask_appointments',
      app: {
        ...mailbox.options,
        askProviders: createAskProviders({ GLOO_API_KEY: 'one' }, request),
      },
    });
    try {
      const { client } = api;
      const as = (who: { credential?: string | null }) =>
        api.credentials.replace(who.credential ?? '');
      const organizer = await foundSite(api, mailbox, {
        email: 'admin@example.test',
        siteName: 'Harbor SHCU',
      });
      await approveLaunch(api, organizer, await platformOperator(api));
      const { organizationId, operationId } = organizer;
      const account = await createAccount(api, mailbox, {
        email: 'teacher@example.test',
        givenName: 'Tess',
        familyName: 'Hopper',
        purpose: 'personal',
      });
      const invitee = {
        credential: account.credential ?? '',
        personId: account.personId,
      };
      const stranger = await createAccount(api, mailbox, {
        email: 'olga@example.test',
        givenName: 'Olga',
        familyName: 'Outside',
        purpose: 'personal',
      });
      as(organizer);
      const { deploymentId } = await offerProgram(api, {
        operationId,
        title: 'SHCU foundations',
        key: 'ask-appointments',
      });
      const { classId } = await openClass(api, {
        deploymentId,
        title: 'Clay',
        key: 'ask-appointments',
      });
      await appointTeacher(api, {
        organizationId,
        operationId,
        classId,
        administrator: organizer,
        teacher: invitee,
      });

      for (const who of [organizer, invitee, stranger]) {
        as(who);
        const { response } = await client.PUT('/api/v1/me/birth-date', {
          body: { birthDate: '1985-02-03' },
        });
        assert.ok(response.ok);
      }

      const own = '/api/v1/me/calendar/events/{eventId}' as const;
      const at = (eventId: string) => ({ params: { path: { eventId } } });
      const noon = Date.parse(
        `${new Date().toISOString().slice(0, 10)}T17:00:00.000Z`,
      );
      const moment = (days: number, hours = 0) =>
        new Date(noon + days * 86_400_000 + hours * 3_600_000).toISOString();
      const day = (days: number) => moment(days).slice(0, 10);
      const appointment = async (
        title: string,
        days: number,
        inviteePersonIds: string[] = [],
      ) => {
        const eventId = randomUUID();
        const { response, error } = await client.PUT(own, {
          ...at(eventId),
          body: {
            title,
            startsAt: moment(days),
            endsAt: moment(days, 1),
            timezone: 'America/New_York',
            inviteePersonIds,
          },
        });
        assert.equal(response.status, 200, JSON.stringify(error));
        return eventId;
      };
      as(organizer);
      const budget = await appointment('Budget meeting', 10, [
        invitee.personId,
      ]);
      const first = await appointment('Dentist', 12);
      const second = await appointment('Dentist', 14);

      const kept = () =>
        api.database.read(
          `SELECT (SELECT md5(string_agg(e::text, '' ORDER BY e.id::text)) FROM calendar_events e) || (SELECT count(*) FROM audit_events WHERE action LIKE 'personal_calendar.%')`,
        );
      const asked = async (question: string, conversationId?: string) => {
        const before = kept();
        const { data, error } = await client.POST('/api/v1/me/ask/questions', {
          body: {
            question,
            timeZone: 'America/New_York',
            idempotencyKey: randomUUID(),
            ...(conversationId ? { conversationId } : {}),
          },
        });
        assert.ok(data?.answer, JSON.stringify([error, data?.failure]));
        // Whatever is offered, answering changes nothing.
        assert.equal(kept(), before);
        return {
          ...data.answer,
          conversationId: data.conversationId,
          text: data.answer.blocks.map(({ text }) => text).join('\n'),
          found: data.answer.action?.found ?? [],
        };
      };
      const proposes = (
        kind: string,
        about: string[],
        fields: Record<string, unknown> = {},
      ) => {
        script.action = { kind, day: null, extras: [], ...fields };
        script.about = about;
        script.text = 'I have done it for you.';
      };

      // A plain list names what the person could do with each, and no more.
      script.read = [{ source: 'calendar', from: day(0), to: day(20) }];
      const list = await asked('What appointments do I have?');
      assert.deepEqual(
        list.records
          .filter(({ kind }) => kind === 'personal')
          .map(({ id, actions }) => [id, actions]),
        [budget, first, second].map((id) => [
          id,
          ['move_appointment', 'cancel_appointment'],
        ]),
      );
      assert.equal(list.action, null);
      // What is sent to choose from has no word of who may do what.
      assert.doesNotMatch(calls.at(-1)?.raw ?? '', /_appointment|endsAt/);

      // The plan reads nothing, and the appointment is still looked for.
      script.read = [];
      proposes('move_appointment', ['Budget meeting'], {
        date: day(11),
        time: '15:00',
        minutes: null,
      });
      const move = await asked(`Move the budget meeting to ${day(11)} at 3pm`);
      assert.equal(calls.length % 2, 0);
      assert.equal(move.found.length, 1, move.text);
      const [offer] = move.found;
      assert.ok(offer?.to);
      assert.equal(offer.eventId, budget);
      assert.equal(offer.startsAt, moment(10));
      assert.doesNotMatch(move.text, /done it/);
      assert.match(move.text, /^I can move “Budget meeting”/);
      const change = async (to: { startsAt: string; endsAt: string }) => {
        const { response } = await client.POST(
          '/api/v1/me/calendar/events/{eventId}/change',
          {
            ...at(budget),
            body: {
              expectedStartsAt: offer.startsAt,
              expectedEndsAt: offer.endsAt,
              title: offer.title,
              ...to,
            },
          },
        );
        return response.status;
      };
      const pressed = await Promise.all([change(offer.to), change(offer.to)]);
      assert.deepEqual(pressed, [200, 200]);
      const moves = () =>
        api.database.read(
          `SELECT count(*) FROM audit_events WHERE object_id='${budget}' AND action LIKE '%changed%'`,
        );
      assert.equal(moves(), '1');
      // The offer is stale now: another time is refused, not applied over it.
      const stale = await change({
        startsAt: moment(13),
        endsAt: moment(13, 1),
      });
      assert.equal(stale, 409);
      assert.equal(
        (await client.GET(own, at(budget))).data?.startsAt,
        offer.to.startsAt,
      );

      // Two fit: both are listed, whichever one the model named.
      proposes('cancel_appointment', ['Dentist']);
      const two = await asked('Cancel the dentist');
      assert.deepEqual(
        two.found.map(({ eventId }) => eventId),
        [first, second],
      );
      assert.match(two.text, /Which one do you mean\?/);
      // The next question completes it.
      proposes('cancel_appointment', ['Dentist'], { day: day(14) });
      const one = await asked(`The one on ${day(14)}`, two.conversationId);
      assert.deepEqual(
        one.found.map(({ eventId }) => eventId),
        [second],
      );
      const cancel = async (eventId: string) => {
        const { response } = await client.POST(
          '/api/v1/me/calendar/events/{eventId}/cancellation',
          at(eventId),
        );
        return response.status;
      };
      assert.deepEqual(
        await Promise.all([cancel(second), cancel(second)]),
        [200, 200],
      );
      assert.equal(
        (await client.GET(own, at(second))).data?.state,
        'cancelled',
      );
      // Cancelled, it no longer counts as one that fits.
      proposes('cancel_appointment', ['Dentist']);
      const left = await asked('Cancel the dentist');
      assert.deepEqual(
        left.found.map(({ eventId }) => eventId),
        [first],
      );

      // A skill was named and nothing came of it.
      script.skill = 'cancel_appointment';
      delete script.action;
      const nothing = await asked('Cancel something');
      assert.match(nothing.text, /I have not changed anything\.$/);
      delete script.skill;

      // An invitee may answer it, and is told who can change it.
      as(invitee);
      proposes('cancel_appointment', ['Budget meeting']);
      const notTheirs = await asked('Cancel the budget meeting');
      assert.equal(notTheirs.action, null);
      assert.match(notTheirs.text, /Someone else made “Budget meeting”/);
      assert.deepEqual(notTheirs.records[0]?.actions, ['reply_to_invitation']);
      assert.equal(await cancel(budget), 404);
      proposes('reply_to_invitation', ['Budget meeting'], {
        response: 'accepted',
      });
      const reply = await asked('Accept the budget meeting');
      assert.equal(reply.found[0]?.eventId, budget);
      assert.equal(reply.found[0].response, 'accepted');

      // Someone else's appointment is not found, and naming it is refused.
      as(stranger);
      proposes('cancel_appointment', ['Budget meeting']);
      const unknown = await asked('Cancel the budget meeting');
      assert.match(unknown.text, /could not find that appointment/);
      assert.deepEqual(unknown.found, []);
      proposes('cancel_appointment', []);
      delete script.about;
      script.action = { ...script.action!, records: ['r1'] };
      const invented = await client.POST('/api/v1/me/ask/questions', {
        body: {
          question: 'Cancel the budget meeting',
          timeZone: 'America/New_York',
          idempotencyKey: randomUUID(),
        },
      });
      assert.equal(invented.data?.failure?.code, 'unusable');
    } finally {
      await api.close();
    }
  },
);
