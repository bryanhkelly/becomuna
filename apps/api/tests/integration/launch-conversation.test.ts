import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createBecomunaClient,
  credentialStore,
} from '../../../../packages/sdk/src/index.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';
import { createLaunchConversationAssistant } from '../../src/launch-conversation-assistant.js';
import {
  AiProviderError,
  type AiProvider,
  type AiRequest,
} from '../../src/modules/ai/provider.js';

const DATABASE = 'becomuna_test_launch_conversation';
const ORGANIZATION = 'f1000000-0000-4000-8000-000000000001';
const OTHER_ORGANIZATION = 'f1000000-0000-4000-8000-000000000002';
const scope = {
  organizationId: ORGANIZATION,
  operationId: 'f1000000-0000-4000-8000-000000000006',
  siteId: 'f1000000-0000-4000-8000-000000000004',
};
const sites =
  '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}' as const;
const launches = `${sites}/launches` as const;
const launch = `${launches}/{launchId}` as const;
const stream = `${launch}/workstreams/{workstream}` as const;

type Script = (request: AiRequest, digest: string) => string;

/** Stands in for Gloo: answers from a script and counts every dispatch. */
function scriptedProvider() {
  const calls: AiRequest[] = [];
  let script: Script | Error = () => '';
  const provider: AiProvider = {
    name: 'gloo',
    complete(request) {
      calls.push(request);
      if (script instanceof Error) return Promise.reject(script);
      const { taskDigest } = JSON.parse(request.input) as {
        taskDigest: string;
      };
      return Promise.resolve({
        provider: 'gloo',
        model: 'fixture-model',
        reference: `fixture-${calls.length}`,
        text: script(request, taskDigest),
      });
    },
  };
  return {
    provider,
    calls,
    answer(next: Script | Error) {
      script = next;
    },
  };
}

const reply = (
  digest: string,
  text: string,
  set: Record<string, unknown> = {},
  findings: unknown[] = [],
) =>
  JSON.stringify({
    schema: 'launch-conversation/v1',
    taskDigest: digest,
    reply: text,
    changes: { set, clear: [] },
    findings,
  });

void test(
  'launch studio conversation: assistant proposals, retries, limits and isolation',
  disposableRun,
  async () => {
    const fixture = scriptedProvider();
    const assisted = await startDisposableApi({
      database: DATABASE,
      app: {
        launchAssistant: createLaunchConversationAssistant(
          fixture.provider,
          'fixture-model',
        ),
      },
    });
    const unassisted = await assisted.spawn({ launchAssistant: null });
    const psql = (_database: string, sql: string) =>
      assisted.database.read(sql);
    const signIn = async (
      subject: string,
      organization = ORGANIZATION,
      baseUrl = assisted.baseUrl,
    ) => {
      const credentials = credentialStore();
      const client = createBecomunaClient({
        baseUrl,
        accessToken: credentials.accessToken,
      });
      const idToken = await assisted.identity.sign(subject);
      const created = await client.POST('/api/v1/auth/sessions', {
        body: { idToken },
      });
      assert.equal(created.response.status, 201, subject);
      const credential: unknown = created.data?.['credential'];
      assert.ok(typeof credential === 'string');
      credentials.replace(credential);
      client.use({
        onRequest({ request }) {
          request.headers.set('X-Becomuna-Organization', organization);
        },
      });
      return client;
    };

    try {
      const staff = await signIn('staff-a');

      // Before any launch exists the site has no current launch.
      const none = await staff.GET(`${launches}/current`, {
        params: { path: scope },
      });
      assert.equal(none.response.status, 200);
      assert.equal(none.data?.launchId, null);

      const created = await staff.POST(launches, {
        params: { path: scope },
        body: { idempotencyKey: 'conversation-launch-1' },
      });
      assert.equal(created.response.status, 200);
      const launchId = created.data?.id;
      assert.ok(launchId);
      const path = { ...scope, launchId };
      const current = await staff.GET(`${launches}/current`, {
        params: { path: scope },
      });
      assert.equal(current.data?.launchId, launchId);

      // Opening creates every section, the three conversation-first ones first.
      const opened = await staff.POST(`${launch}/workspace`, {
        params: { path },
      });
      assert.equal(opened.response.status, 200);
      assert.deepEqual(
        opened.data?.workstreams.map((row) => row.key).slice(0, 4),
        ['site_identity', 'delivery', 'network_affiliation', 'website_brand'],
      );
      assert.equal(opened.data?.workstreams.length, 11);
      const studio = await staff.GET(`${launch}/studio`, {
        params: { path },
      });
      assert.equal(studio.data?.assistant.available, true);
      assert.equal(studio.data?.sections.length, 11);
      assert.equal(studio.data?.sections[0]?.title, 'Your site');

      // A message gets a reply and an assistant proposal; nothing is
      // written to the brief until the person accepts it.
      const identity: typeof path & {
        workstream: 'site_identity' | 'delivery' | 'network_affiliation';
      } = { ...path, workstream: 'site_identity' };
      const say = (text: string, key: string, target = identity) =>
        staff.POST(`${stream}/conversation/messages`, {
          params: { path: target },
          body: { body: text, idempotencyKey: key },
        });
      fixture.answer((request, digest) => {
        assert.match(request.input, /Harbor Learning/);
        assert.doesNotMatch(
          request.input,
          /f1000000-0000-4000-8000-000000000026/,
        );
        return reply(
          digest,
          'Welcome, Harbor Learning. Who does the site serve?',
          {
            'site.name': {
              state: 'known',
              value: 'Harbor Learning',
              basis: 'inferred',
              note: 'From your first message.',
            },
          },
          [
            {
              kind: 'question',
              message: 'Who does the site serve?',
              path: 'community.served',
            },
          ],
        );
      });
      const first = await say('We are Harbor Learning.', 'message-1');
      assert.equal(first.response.status, 200);
      assert.equal(fixture.calls.length, 1);
      const turns = first.data?.turns ?? [];
      assert.deepEqual(
        turns.map((turn) => [turn.author, turn.state]),
        [
          ['person', 'completed'],
          ['assistant', 'completed'],
        ],
      );
      const proposal = turns[1]?.proposal;
      assert.ok(proposal);
      assert.equal(proposal.origin, 'assistant');
      assert.equal(proposal.state, 'submitted');
      assert.equal(proposal.generator?.provider, 'gloo');
      assert.equal(proposal.generator?.task, 'launch.conversation/v1');
      // The brief shows the site's saved name until a different answer is
      // accepted; the proposal alone changes nothing.
      assert.equal(
        first.data?.workstream.fields['site.name']?.value,
        'Harbor Hall',
      );

      // A retried request is answered from the record, not the provider.
      const replayed = await say('We are Harbor Learning.', 'message-1');
      assert.equal(replayed.response.status, 200);
      assert.equal(fixture.calls.length, 1);
      assert.deepEqual(replayed.data?.turns, first.data?.turns);

      // Accepting the proposal applies it to the brief.
      const decided = await staff.POST(
        `${stream}/proposals/{proposalId}/decision`,
        {
          params: { path: { ...identity, proposalId: proposal.id } },
          body: {
            decision: 'applied',
            expectedRevision: proposal.baseBriefRevision,
          },
        },
      );
      assert.equal(decided.response.status, 200, JSON.stringify(decided.error));
      const conversation = await staff.GET(`${stream}/conversation`, {
        params: { path: identity },
      });
      assert.equal(
        conversation.data?.workstream.fields['site.name']?.value,
        'Harbor Learning',
      );
      assert.equal(conversation.data?.turns[1]?.proposal?.state, 'applied');

      // A reply that only talks proposes nothing.
      fixture.answer((_request, digest) =>
        reply(digest, 'Thanks. Tell me about the community you serve.'),
      );
      const second = await say('Hi again.', 'message-2');
      assert.equal(second.data?.turns.length, 4);
      assert.equal(second.data?.turns[3]?.proposal, null);
      assert.equal(second.data?.turns[3]?.state, 'completed');
      // The assistant saw the earlier exchange.
      assert.match(fixture.calls[1]?.input ?? '', /Welcome, Harbor Learning/);

      // Output that fails validation records nothing from the model.
      fixture.answer((_request, digest) =>
        reply(digest, 'Set it.', { 'site.secret': { state: 'unknown' } }),
      );
      const invalid = await say('Anything else?', 'message-3');
      assert.equal(invalid.response.status, 200);
      const rejected = invalid.data?.turns.at(-1);
      assert.ok(rejected && ['failed', 'uncertain'].includes(rejected.state));
      assert.equal(rejected.body, null);
      assert.equal(rejected.proposal, null);

      // A provider failure after dispatch is uncertain and never retried.
      fixture.answer(new AiProviderError('unavailable'));
      const failed = await say('Are you there?', 'message-4');
      assert.equal(failed.response.status, 200);
      const lost = failed.data?.turns.at(-1);
      assert.equal(lost?.state, 'uncertain');
      assert.equal(lost?.failure, 'provider_uncertain');
      const calls = fixture.calls.length;
      await say('Are you there?', 'message-4');
      assert.equal(fixture.calls.length, calls);

      // A message that names a learner is neither kept nor sent.
      const named = await say('Ask LEARNER, Ada to open.', 'message-5');
      assert.equal(named.response.status, 422);
      assert.equal(
        (named.error as { code?: string } | undefined)?.code,
        'message_names_a_learner',
      );
      assert.equal(fixture.calls.length, calls);

      // A reply still in flight blocks another message in that section only.
      fixture.answer((_request, digest) => reply(digest, 'Delivery noted.'));
      const delivery = { ...path, workstream: 'delivery' as const };
      const elsewhere = await say('We meet in person.', 'delivery-1', delivery);
      assert.equal(elsewhere.data?.turns.at(-1)?.state, 'completed');
      psql(
        DATABASE,
        `INSERT INTO launch_conversation_turns
           (id,launch_id,workstream_id,sequence,author,state,reply_to,created_by)
         SELECT gen_random_uuid(),t.launch_id,t.workstream_id,1000,'assistant','pending',t.id,t.created_by
           FROM launch_conversation_turns t
           JOIN launch_workstreams w ON w.id=t.workstream_id
          WHERE w.key='delivery' AND t.author='person' LIMIT 1`,
      );
      const busy = await say('And online too.', 'delivery-2', delivery);
      assert.equal(busy.response.status, 409);
      assert.equal(
        (busy.error as { code?: string } | undefined)?.code,
        'assistant_replying',
      );

      // Turns are append-only even for the table owner's own role.
      assert.throws(() =>
        psql(
          DATABASE,
          `SET ROLE becomuna_app; DELETE FROM launch_conversation_turns`,
        ),
      );
      assert.throws(() =>
        psql(
          DATABASE,
          `UPDATE launch_conversation_turns SET body='changed' WHERE author='person'`,
        ),
      );

      // Without an assistant the person is told and the forms remain.
      const manual = await signIn('staff-a', ORGANIZATION, unassisted.baseUrl);
      const offline = await manual.GET(`${launch}/studio`, {
        params: { path },
      });
      assert.equal(offline.data?.assistant.available, false);
      const network = { ...path, workstream: 'network_affiliation' as const };
      const unanswered = await manual.POST(`${stream}/conversation/messages`, {
        params: { path: network },
        body: { body: 'We are independent.', idempotencyKey: 'network-1' },
      });
      assert.equal(unanswered.response.status, 200);
      assert.equal(unanswered.data?.turns.at(-1)?.state, 'failed');
      assert.equal(
        unanswered.data?.turns.at(-1)?.failure,
        'assistant_unavailable',
      );
      // What was written while the assistant was off stays out of later
      // requests where it names a learner.
      await manual.POST(`${stream}/conversation/messages`, {
        params: { path: network },
        body: { body: 'Ada Learner knows them.', idempotencyKey: 'network-2' },
      });
      fixture.answer((request, digest) => {
        assert.match(request.input, /We are independent/);
        assert.doesNotMatch(request.input, /Ada/);
        return reply(digest, 'Noted.');
      });
      const later = await say('Nothing to add.', 'network-3', network);
      assert.equal(later.data?.turns.at(-1)?.state, 'completed');

      // Another organization sees nothing and cannot write.
      const outsider = await signIn('outsider', OTHER_ORGANIZATION);
      const foreign = { ...identity, organizationId: OTHER_ORGANIZATION };
      const peek = await outsider.GET(`${stream}/conversation`, {
        params: { path: identity },
      });
      assert.ok([403, 404].includes(peek.response.status));
      const intrude = await outsider.POST(`${stream}/conversation/messages`, {
        params: { path: foreign },
        body: { body: 'Hello', idempotencyKey: 'outsider-1' },
      });
      assert.ok([403, 404].includes(intrude.response.status));
      assert.equal(
        psql(
          DATABASE,
          `SELECT count(*) FROM launch_conversation_turns WHERE body='Hello'`,
        ),
        '0',
      );

      // The organization's daily reply limit is enforced in the database.
      psql(
        DATABASE,
        `INSERT INTO launch_conversation_turns
           (id,launch_id,workstream_id,sequence,author,state,reply_to,created_by,settled_at,failure)
         SELECT gen_random_uuid(),t.launch_id,t.workstream_id,2000+g,'assistant','failed',t.id,t.created_by,now(),'seeded'
           FROM launch_conversation_turns t
           JOIN launch_workstreams w ON w.id=t.workstream_id
          CROSS JOIN generate_series(1,200) g
          WHERE w.key='site_identity' AND t.author='person' AND t.sequence=1`,
      );
      const limited = await say('One more?', 'message-5');
      assert.equal(limited.response.status, 429);
      assert.equal(
        (limited.error as { code?: string } | undefined)?.code,
        'assistant_limit_reached',
      );

      // The runtime roles have no direct access to the table.
      assert.equal(
        psql(
          DATABASE,
          `SELECT has_table_privilege('becomuna_app','launch_conversation_turns','SELECT,INSERT,UPDATE,DELETE')
               OR has_table_privilege('becomuna_api_runtime','launch_conversation_turns','SELECT,INSERT,UPDATE,DELETE')`,
        ),
        'f',
      );
    } finally {
      await unassisted.close();
      await assisted.close();
    }
  },
);
