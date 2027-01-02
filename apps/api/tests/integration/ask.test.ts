import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createAskProviders } from '../../src/ask-assistant.js';
import { createDatabase } from '../../src/foundation/database.js';
import { ApiError } from '../../src/foundation/errors.js';
import {
  createAskService,
  type ReadAskSource,
} from '../../src/modules/assistant/service.js';
import {
  accountMailbox,
  createAccount,
  createTeenager,
  joinClass,
  offerProgram,
  openClass,
  platformOperator,
} from './support/builders.js';
import { scriptedProviders } from './support/ask-providers.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

void test(
  'adults ask about what they can see; settings apply at once and children stay out when switched off',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const { calls, script, request } = scriptedProviders();
    const keys = { GLOO_API_KEY: 'fixture-one', GEMINI_API_KEY: 'fixture-two' };
    const api = await startDisposableApi({
      database: 'becomuna_test_ask',
      app: {
        ...mailbox.options,
        askProviders: createAskProviders(keys, request),
      },
    });
    const without = await api.spawn({
      ...mailbox.options,
      askProviders: createAskProviders({}, request),
    });
    const direct = createDatabase({
      connectionString: api.database.runtimeUrl,
      runtimeRole: 'becomuna_api_runtime',
      appRole: 'becomuna_app',
      poolMax: 2,
      databaseName: api.database.name,
    });
    try {
      const { client } = api;
      const as = (who: { credential: string }) =>
        api.credentials.replace(who.credential);
      const ask = (
        question: string,
        change: { conversationId?: string; idempotencyKey?: string } = {},
        on = client,
      ) =>
        on.POST('/api/v1/me/ask/questions', {
          body: {
            question,
            timeZone: 'America/New_York',
            idempotencyKey: randomUUID(),
            ...change,
          },
        });
      const asked = async (...input: Parameters<typeof ask>) => {
        const { data, error, response } = await ask(...input);
        assert.equal(response.status, 200, JSON.stringify(error));
        assert.ok(data);
        return data;
      };
      const settings = '/api/v1/platform/ask-settings' as const;
      const lastSent = () => calls.at(-1)!;

      const { deploymentId } = await (async () => {
        await platformOperator(api).then(as);
        return offerProgram(api, {
          operationId: 'f1000000-0000-4000-8000-000000000006',
          title: 'Community leadership',
          key: 'leadership',
        });
      })();
      const { classId } = await openClass(api, {
        deploymentId,
        title: 'Leading together',
        key: 'leading',
      });
      const { parent, teenager } = await createTeenager(api, mailbox, {
        familyName: 'Rivers',
        teenager: { email: 'theo@example.test', givenName: 'Theo' },
        parent: { email: 'pia@example.test', givenName: 'Pia' },
      });
      const outsider = await createAccount(api, mailbox, {
        email: 'olga@example.test',
        purpose: 'personal',
        givenName: 'Olga',
        familyName: 'Outside',
      });
      const stranger = { credential: outsider.credential ?? '' };

      // Someone under 18 is refused; someone of unknown age gives a birth date.
      as(teenager);
      const young = await client.GET('/api/v1/me/ask');
      assert.equal(young.data?.access, 'minor');
      const refused = await ask('What is due?');
      assert.equal(refused.response.status, 403);
      assert.equal(refused.error?.code, 'adults_only');
      const administrator = await platformOperator(api);
      as(administrator);
      assert.equal(
        (await client.GET('/api/v1/me/ask')).data?.access,
        'birth_date_needed',
      );
      const unknown = await ask('What is due?');
      assert.equal(unknown.error?.code, 'birth_date_needed');
      const dated = await client.PUT('/api/v1/me/birth-date', {
        body: { birthDate: '1985-02-03' },
      });
      assert.equal(dated.response.status, 200);
      const { actions, ...ready } =
        (await client.GET('/api/v1/me/ask')).data ?? {};
      assert.deepEqual(ready, { access: 'adult', available: true });
      assert.equal(actions?.[0]?.button, 'Add appointment');
      assert.equal(calls.length, 0);

      // It starts without children's details; an administrator allows them.
      const initial = await client.GET(settings);
      assert.deepEqual(
        [
          initial.data?.version,
          initial.data?.provider,
          initial.data?.childDetails,
        ],
        [1, 'gloo', false],
      );
      const allowed = await client.PUT(settings, {
        body: { expectedVersion: 1, provider: 'gloo', childDetails: true },
      });
      assert.equal(allowed.data?.childDetails, true);

      // A parent with no organization asks; the answer names what was read.
      as(parent);
      await joinClass(api, { classId, personId: parent.personId, key: 'pia' });
      script.read = [
        { source: 'learning' },
        { source: 'work' },
        { source: 'calendar', from: '2026-12-01', to: '2027-02-15' },
        { source: 'records', text: 'Theo' },
      ];
      const key = randomUUID();
      const first = await asked('How are Theo and I doing?', {
        idempotencyKey: key,
      });
      assert.equal(first.state, 'ready', JSON.stringify(first));
      assert.deepEqual(
        first.answer?.readings.map((item) => [item.source, item.state]),
        [
          ['learning', 'read'],
          ['work', 'read'],
          ['calendar', 'read'],
          ['records', 'read'],
        ],
      );
      const child = first.answer?.records.find((item) => item.kind === 'child');
      assert.deepEqual(
        [child?.source, child?.title, child?.id],
        ['records', 'Theo Rivers', teenager.personId],
      );
      assert.ok(
        first.answer?.records.some(
          (item) => item.source === 'learning' && item.classId === classId,
        ),
      );
      assert.equal(first.answer?.action, null);
      assert.equal(calls.length, 2);
      assert.deepEqual(
        calls.map(({ host, model }) => [host, model]),
        Array(2).fill([
          'platform.ai.gloo.com',
          'gloo-anthropic-claude-sonnet-5.5',
        ]),
      );
      assert.match(lastSent().raw, /Theo Rivers/);
      // No identity of ours, and not who is asking.
      assert.doesNotMatch(lastSent().raw, /Pia|example\.test/);
      assert.ok(!lastSent().raw.includes(parent.personId));
      assert.ok(!lastSent().raw.includes(teenager.personId));

      // The same request again is answered from the record.
      const again = await asked('How are Theo and I doing?', {
        idempotencyKey: key,
      });
      assert.deepEqual(again, first);
      assert.equal(calls.length, 2);
      const other = await ask('Something else', { idempotencyKey: key });
      assert.equal(other.response.status, 409);
      assert.equal(
        api.database.read(
          `SELECT string_agg(concat_ws(' ', step, provider, state, input_tokens, output_tokens), ', ' ORDER BY step DESC) FROM ask_dispatches`,
        ),
        'understand gloo completed 90 10, answer gloo completed 90 10',
      );

      // A child asking for a guardian is waiting work, and is never sent.
      const born = new Date();
      born.setUTCFullYear(born.getUTCFullYear() - 15, 0, 1);
      await createAccount(api, mailbox, {
        email: 'zeb@example.test',
        purpose: 'personal',
        givenName: 'Zebulon',
        familyName: 'Rivers',
        birthDate: born.toISOString().slice(0, 10),
        guardianEmail: 'pia@example.test',
      });
      as(parent);
      script.read = [{ source: 'work' }];
      await asked('What is waiting for me?');
      assert.doesNotMatch(lastSent().raw, /Zebulon/);
      assert.equal(
        lastSent().sent.read?.[0]?.facts?.['Waiting without a date'],
        '0',
      );

      // Someone else's question finds nothing about them, and reads nothing.
      as(stranger);
      script.read = [{ source: 'records', text: 'Theo Rivers' }];
      const theirs = await asked('Tell me about that learner');
      assert.deepEqual(theirs.answer?.records, []);
      assert.deepEqual(lastSent().sent.read?.[0]?.records, []);
      const conversationPath = {
        params: { path: { conversationId: first.conversationId } },
      };
      const conversation = '/api/v1/me/ask/conversations/{conversationId}';
      for (const { response } of [
        await client.GET(conversation, conversationPath),
        await client.DELETE(conversation, conversationPath),
        await client.PUT('/api/v1/me/ask/turns/{turnId}/feedback', {
          params: { path: { turnId: first.turnId } },
          body: { rating: 'down' },
        }),
        await client.POST('/api/v1/me/ask/turns/{turnId}/stop', {
          params: { path: { turnId: first.turnId } },
        }),
        await ask('And?', { conversationId: first.conversationId }),
        await client.GET(settings),
        await client.PUT(settings, {
          body: { expectedVersion: 1, provider: 'gloo', childDetails: true },
        }),
      ])
        assert.equal(response.status, 404);

      // A read that is refused stays refused: the answer is told only that.
      const failing =
        (error: Error): ReadAskSource =>
        () =>
          Promise.reject(error);
      const service = (read: ReadAskSource) =>
        createAskService(direct, createAskProviders(keys, request), read);
      const input = () => ({
        question: 'What about work?',
        timeZone: 'UTC',
        idempotencyKey: randomUUID(),
      });
      script.read = [{ source: 'work' }];
      const closed = await service(
        failing(new ApiError(404, 'not_found', 'Private words')),
      ).ask(stranger.credential, input());
      assert.deepEqual(closed.answer?.readings, [
        { source: 'work', state: 'refused', found: 0, partial: false },
      ]);
      assert.deepEqual(lastSent().sent.read, [
        { source: 'work', state: 'refused' },
      ]);
      // A fault of ours is reported, and the question is settled.
      await assert.rejects(
        service(failing(new Error('broken'))).ask(stranger.credential, input()),
      );
      assert.equal(
        api.database.read(
          `SELECT count(*) FROM ask_turns WHERE state='pending'`,
        ),
        '0',
      );

      // Settings: refused without a key, a model or the latest version.
      as(administrator);
      const change = (body: {
        expectedVersion: number;
        provider: string;
        childDetails: boolean;
        models?: { provider: string; model: string | null }[];
      }) => client.PUT(settings, { body });
      const start = await client.GET(settings);
      assert.deepEqual(
        [start.data?.version, start.data?.provider, start.data?.childDetails],
        [2, 'gloo', true],
      );
      assert.ok(!JSON.stringify(start.data).includes('fixture-'));
      assert.deepEqual(
        start.data?.providers.filter(({ connected }) => connected),
        [
          {
            provider: 'gloo',
            connected: true,
            model: 'gloo-anthropic-claude-sonnet-5.5',
          },
          { provider: 'gemini', connected: true, model: null },
        ],
      );
      const gemini = { provider: 'gemini', model: 'fixture-gemini' };
      const base = { expectedVersion: 2, childDetails: true };
      const refusals: [Parameters<typeof change>[0], number, string][] = [
        [
          {
            ...base,
            provider: 'openai',
            models: [{ provider: 'openai', model: 'one' }],
          },
          422,
          'provider_not_connected',
        ],
        [{ ...base, provider: 'gemini' }, 422, 'provider_without_model'],
        [{ ...base, provider: 'other' }, 400, 'invalid_request'],
        [
          { ...base, expectedVersion: 3, provider: 'gloo' },
          409,
          'conflict_revision',
        ],
      ];
      for (const [body, status, code] of refusals) {
        const { response, error } = await change(body);
        assert.deepEqual([response.status, error?.code], [status, code]);
      }

      // A change applies to the next question, on the running server.
      const chosen = { ...base, provider: 'gemini', models: [gemini] };
      const saved = await change(chosen);
      assert.equal(saved.response.status, 200, JSON.stringify(saved.error));
      assert.equal(saved.data?.version, 3);
      assert.equal(saved.data?.changes[0]?.changedBy !== null, true);
      assert.equal(saved.data?.changes[1]?.provider, 'gloo');
      assert.equal((await change(chosen)).data?.version, 3);
      const stale = await change({ ...base, provider: 'gloo' });
      assert.equal(stale.response.status, 409);
      as(parent);
      script.read = [{ source: 'records', text: 'Rivers' }];
      const followUp = await asked('And in my family?', {
        conversationId: first.conversationId,
      });
      assert.equal(followUp.state, 'ready');
      assert.deepEqual(
        [lastSent().host, lastSent().model],
        ['generativelanguage.googleapis.com', 'fixture-gemini'],
      );
      assert.equal(lastSent().sent.earlier[0]?.question, first.question);
      assert.match(lastSent().raw, /Theo Rivers/);

      // Switched off: no child's name leaves, in a question, a record or the
      // conversation so far, and the answer is told that something is missing.
      as(administrator);
      const off = await change({
        expectedVersion: 3,
        provider: 'gemini',
        childDetails: false,
      });
      assert.equal(off.data?.childDetails, false);
      as(parent);
      const before = calls.length;
      const named = await asked('How is theo doing?');
      assert.equal(named.failure?.code, 'names_a_child');
      assert.equal(calls.length, before);
      script.read = [
        { source: 'records', text: 'Rivers' },
        { source: 'work' },
        { source: 'learning' },
      ];
      const quiet = await asked('Who is in my family?', {
        conversationId: first.conversationId,
      });
      assert.equal(quiet.state, 'ready');
      assert.equal(calls.slice(before).length, 2);
      for (const call of calls.slice(before)) {
        assert.doesNotMatch(call.raw, /Theo/i);
        assert.deepEqual(call.sent.earlier, []);
      }
      const [family, , learning] = lastSent().sent.read ?? [];
      assert.deepEqual([family?.records, family?.partial], [[], true]);
      assert.ok(
        learning?.records?.some(({ title }) => title === 'Leading together'),
        'their own learning is still read',
      );
      // And back on, both earlier turns are there again.
      as(administrator);
      await change({
        expectedVersion: 4,
        provider: 'gemini',
        childDetails: true,
      });
      as(parent);
      await asked('And now?', { conversationId: first.conversationId });
      assert.equal(lastSent().sent.earlier.length, 3);

      // What went wrong is said plainly; the technical reason is only kept.
      script.status = 429;
      const busy = await asked('What is next?');
      assert.equal(busy.failure?.code, 'busy');
      script.status = 200;
      script.text = 'You have 77 things to do.';
      const wrong = await asked('What is next?');
      assert.equal(wrong.failure?.code, 'unusable');
      assert.equal(wrong.answer, null);
      assert.equal(
        api.database.read(
          `SELECT string_agg(technical_failure, ',' ORDER BY created_at) FROM ask_dispatches WHERE state='failed'`,
        ),
        'rate_limited,unsupported_figure',
      );
      delete script.text;

      // A provider that lost its key: Ask is unavailable, and nothing steps in.
      without.credentials.replace(parent.credential);
      const lost = await without.client.GET('/api/v1/me/ask');
      assert.equal(lost.data?.available, false);
      const count = calls.length;
      const silent = await asked('What is next?', {}, without.client);
      assert.equal(silent.failure?.code, 'unavailable');
      assert.equal(calls.length, count);

      // A question is followed while it is answered, and stopped between steps.
      script.read = [{ source: 'work' }];
      let seen: unknown;
      const stopped = await service(async () => {
        const { data } = await client.GET('/api/v1/me/ask/current');
        seen = data?.turn?.stage;
        const stop = await client.POST('/api/v1/me/ask/turns/{turnId}/stop', {
          params: { path: { turnId: data?.turn?.turnId ?? '' } },
        });
        assert.equal(stop.data?.state, 'stopped');
        return {
          records: [],
          facts: {},
          factsConcernOthers: false,
          partial: false,
        };
      }).ask(parent.credential, input());
      assert.equal(seen, 'work');
      assert.equal(stopped.state, 'stopped');
      assert.equal(stopped.answer, null);
      // The answer was never asked of a provider, and the person is free again.
      assert.deepEqual(
        calls.slice(count).map(({ sent }) => sent.schema),
        ['ask-plan/v1'],
      );
      const idle = await client.GET('/api/v1/me/ask/current');
      assert.equal(idle.data?.turn, null);
      await client.DELETE(conversation, {
        params: { path: { conversationId: stopped.conversationId } },
      });

      // Asked to add an appointment, it offers one and adds nothing itself.
      const day = new Date(Date.now() + 30 * 86_400_000)
        .toISOString()
        .slice(0, 10);
      const weekday = new Intl.DateTimeFormat('en-US', {
        weekday: 'long',
        timeZone: 'UTC',
      }).format(new Date(day));
      const appointments = () =>
        api.database.read('SELECT count(*) FROM calendar_events');
      const held = appointments();
      const proposal = {
        kind: 'add_appointment',
        title: 'Private meeting',
        date: day,
        time: '09:00',
        minutes: 60,
        extras: [],
      };
      script.read = [];
      script.text = 'I have added it to your calendar.';
      script.action = { ...proposal, date: null };
      const unclear = await asked('Schedule a private meeting with Olga');
      assert.deepEqual(unclear.answer?.action, {
        kind: 'add_appointment',
        appointment: null,
        found: [],
      });
      script.action = proposal;
      const offer = await asked(`${weekday} ${day} at 9am for 1 hour`, {
        conversationId: unclear.conversationId,
      });
      const wanted = offer.answer?.action?.appointment;
      assert.ok(wanted, JSON.stringify(offer));
      // Our own words, never a claim that it was done; the invitation is not lost.
      const offered = offer.answer?.blocks.map(({ text }) => text).join(' ');
      assert.match(offered ?? '', /only when you press Add appointment/);
      assert.match(offered ?? '', /nobody is invited/);
      assert.doesNotMatch(offered ?? '', /I have added/);
      assert.deepEqual(
        [wanted.title, wanted.timeZone],
        ['Private meeting', 'America/New_York'],
      );
      assert.equal(
        Date.parse(wanted.endsAt) - Date.parse(wanted.startsAt),
        3_600_000,
      );
      assert.equal(appointments(), held);
      const eventPath = { params: { path: { eventId: wanted.eventId } } };
      const own = '/api/v1/me/calendar/events/{eventId}';
      assert.equal((await client.GET(own, eventPath)).response.status, 404);

      // The person adds it with the calendar's command; twice makes one.
      const add = () =>
        client.PUT(own, {
          ...eventPath,
          body: {
            title: wanted.title,
            startsAt: wanted.startsAt,
            endsAt: wanted.endsAt,
            timezone: wanted.timeZone,
            inviteePersonIds: [],
          },
        });
      const [one, two] = await Promise.all([add(), add()]);
      assert.deepEqual([one.response.status, two.response.status], [200, 200]);
      assert.equal(appointments(), String(Number(held) + 1));
      assert.equal((await client.GET(own, eventPath)).data?.state, 'scheduled');
      assert.equal(
        api.database.read(
          `SELECT count(*) FROM audit_events WHERE object_id='${wanted.eventId}' AND action='personal_calendar.event_created'`,
        ),
        '1',
      );
      // Opened again, the offer names the same appointment.
      const reopened = await client.GET(conversation, {
        params: { path: { conversationId: unclear.conversationId } },
      });
      assert.deepEqual(reopened.data?.turns[1]?.answer, offer.answer);
      as(stranger);
      assert.equal((await client.GET(own, eventPath)).response.status, 404);
      as(parent);
      script.action = { ...proposal, organizer: 'someone' };
      const odd = await asked(`Meeting ${weekday} ${day} at 9am`);
      assert.equal(odd.failure?.code, 'unusable');
      for (const { conversationId } of [unclear, odd])
        await client.DELETE(conversation, {
          params: { path: { conversationId } },
        });
      delete script.action;
      delete script.text;

      // The person rates an answer, reads back and deletes for good.
      const marked = await client.PUT(
        '/api/v1/me/ask/turns/{turnId}/feedback',
        {
          params: { path: { turnId: first.turnId } },
          body: {
            rating: 'down',
            reasons: ['wrong'],
            note: ' Theo moved ',
          },
        },
      );
      assert.deepEqual(marked.data, {
        rating: 'down',
        ratingReasons: ['wrong'],
        ratingNote: 'Theo moved',
      });
      const readBack = await client.GET(conversation, conversationPath);
      assert.equal(readBack.data?.turns.length, 4);
      assert.equal(readBack.data?.turns[0]?.ratingNote, 'Theo moved');
      const page = await client.GET('/api/v1/me/ask/conversations', {
        params: { query: { limit: 2 } },
      });
      assert.equal(page.data?.items.length, 2);
      const rest = await client.GET('/api/v1/me/ask/conversations', {
        params: { query: { cursor: page.data?.nextCursor ?? '' } },
      });
      const all = [...(page.data?.items ?? []), ...(rest.data?.items ?? [])];
      assert.equal(new Set(all.map((item) => item.conversationId)).size, 6);
      const gone = await client.DELETE(conversation, conversationPath);
      assert.deepEqual(gone.data, { deleted: true });
      const missing = await client.GET(conversation, conversationPath);
      assert.equal(missing.response.status, 404);
      assert.equal(
        api.database.read(
          `SELECT count(*) FROM ask_turns WHERE conversation_id='${first.conversationId}'`,
        ),
        '0',
      );
      api.credentials.replace('');
      for (const { response } of [
        await ask('Hello?'),
        await client.GET('/api/v1/me/ask'),
        await client.GET('/api/v1/me/ask/conversations'),
        await client.GET(conversation, conversationPath),
        await client.GET(settings),
        await client.GET('/api/v1/me/ask/current'),
        await client.POST('/api/v1/me/ask/turns/{turnId}/stop', {
          params: { path: { turnId: first.turnId } },
        }),
      ])
        assert.equal(response.status, 401);
    } finally {
      await direct.close();
      await without.close();
      await api.close();
    }
  },
);
