import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { makeDocx, p } from '../docx-fixture.js';
import { DOCX_MEDIA_TYPE } from '../../src/modules/content-intelligence/document-extraction.js';
import {
  AiProviderError,
  type AiProvider,
  type AiRequest,
} from '../../src/modules/ai/provider.js';
import type { paths } from '../../../../packages/sdk/src/index.js';
import { createWritingAssistant } from '../../src/writing-help-assistant.js';
import {
  accountMailbox,
  appointTeacher,
  createAccount,
  fileStore,
  joinClass,
  offerProgram,
  openClass,
  uploadDocument,
} from './support/builders.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

const harbor = {
  organizationId: 'f1000000-0000-4000-8000-000000000001',
  operationId: 'f1000000-0000-4000-8000-000000000006',
};
const siteId = 'f1000000-0000-4000-8000-000000000004';
const help = '/api/v1/organizations/{organizationId}/writing-help' as const;

/** Stands in for the provider: answers with what the test sets. */
function scriptedProvider() {
  const calls: AiRequest[] = [];
  let next: Record<string, string> | Error = {};
  const provider: AiProvider = {
    name: 'gloo',
    complete(request) {
      calls.push(request);
      if (next instanceof Error) return Promise.reject(next);
      const { taskDigest } = JSON.parse(request.input) as {
        taskDigest: string;
      };
      return Promise.resolve({
        provider: 'gloo',
        model: 'fixture-model',
        reference: `fixture-${calls.length}`,
        text: JSON.stringify({
          schema: 'writing-help/v1',
          taskDigest,
          fields: next,
          check: ['Read it aloud.'],
        }),
        usage: {
          status: 'actual',
          inputTokens: 900,
          outputTokens: 80,
          totalTokens: 980,
        },
      });
    },
  };
  return {
    provider,
    calls,
    answer(value: Record<string, string> | Error) {
      next = value;
    },
  };
}

void test(
  'staff get drafts while they write; names, refusals, limits and no provider are said plainly',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const store = fileStore();
    // Hands out the last uploaded file, as private storage does on download.
    let held = { bytes: new Uint8Array(), contentType: '' };
    const downloads = createServer((_, reply) => {
      reply.setHeader('Content-Type', held.contentType);
      reply.setHeader('Content-Length', held.bytes.length);
      reply.end(held.bytes);
    });
    await new Promise<void>((done) =>
      downloads.listen(0, '127.0.0.1', () => done()),
    );
    const address = `http://127.0.0.1:${(downloads.address() as AddressInfo).port}/`;
    const files = {
      serve(bytes: Uint8Array, contentType: string) {
        held = { bytes: new Uint8Array(bytes), contentType };
        store.serve(bytes, contentType);
      },
    };
    const script = scriptedProvider();
    const app = {
      ...mailbox.options,
      ...store.options,
      fileStorage: {
        ...store.options.fileStorage!,
        createDownload: () => address,
      },
    };
    const api = await startDisposableApi({
      database: 'becomuna_test_writing_help',
      app: {
        ...app,
        writingAssistant: createWritingAssistant(
          script.provider,
          'fixture-model',
        ),
      },
    });
    const without = await api.spawn({ ...app, writingAssistant: null });
    try {
      const { client } = api;
      const params = { path: { organizationId: harbor.organizationId } };
      const headers = { 'x-becomuna-organization': harbor.organizationId };
      type Ask = NonNullable<
        paths[`${typeof help}/requests`]['post']['requestBody']
      >['content']['application/json'];
      const body = (change: Partial<Ask>): Ask => ({
        kind: 'lesson_plan',
        action: 'draft',
        wanted: ['goals'],
        written: [],
        note: 'Listening to each other, for beginners',
        notAboutALearner: true,
        idempotencyKey: randomUUID(),
        ...change,
      });
      const ask = (change: Partial<Ask>, on = client) =>
        on.POST(`${help}/requests`, { headers, params, body: body(change) });
      const status = async (
        result: Promise<{
          response: Response;
          data?: unknown;
          error?: unknown;
        }>,
        expected: number,
        step: string,
      ) => {
        const { response, data, error } = await result;
        assert.equal(
          response.status,
          expected,
          `${step}: ${JSON.stringify(data ?? error)}`,
        );
        return (error as { code?: string } | undefined)?.code;
      };
      const sent = () => script.calls.at(-1)?.input ?? '';

      const person = (givenName: string) =>
        createAccount(api, mailbox, {
          email: `${givenName.toLowerCase()}@example.test`,
          purpose: 'personal',
          givenName,
          familyName: 'Rivers',
        });
      const dana = await person('Dana');
      const tess = await person('Tess');
      const as = (who: { credential?: string | null }) =>
        api.credentials.replace(who.credential ?? '');
      const administrator = {
        credential:
          (await api.signIn('staff-a', harbor.organizationId)).credential ?? '',
      };
      const { deploymentId } = await offerProgram(api, {
        operationId: harbor.operationId,
        title: 'Community leadership',
        key: 'leadership',
      });
      const { classId } = await openClass(api, {
        deploymentId,
        title: 'Leading together',
        key: 'leading',
      });
      as(dana);
      await joinClass(api, { classId, personId: dana.personId, key: 'dana' });
      await appointTeacher(api, {
        ...harbor,
        classId,
        administrator,
        teacher: { credential: tess.credential ?? '', personId: tess.personId },
      });

      // The teacher of the class asks; only the words of the form are sent.
      as(tess);
      const before = await client.GET(help, { headers, params });
      assert.deepEqual(before.data, {
        available: true,
        provider: 'gloo',
        left: 40,
      });
      script.answer({ goals: 'Learners can say back what they heard.' });
      const plan = {
        subjectId: classId,
        written: [
          { name: 'title', text: 'Listening. Questions: tess@example.test' },
          { name: 'support', text: 'Sits near the front because of hearing' },
        ],
        idempotencyKey: randomUUID(),
      } satisfies Partial<Ask>;
      const drafted = await ask(plan);
      assert.equal(drafted.response.status, 200, JSON.stringify(drafted.error));
      const requestId = drafted.data?.requestId ?? '';
      assert.deepEqual(drafted.data, {
        requestId,
        state: 'ready',
        failure: null,
        drafts: [
          { name: 'goals', text: 'Learners can say back what they heard.' },
        ],
        check: ['Read it aloud.'],
        basedOn: [
          'What you have written here',
          'Your note',
          'Not sent: email addresses, telephone numbers and identity numbers',
        ],
      });
      assert.match(sent(), /Listening\. Questions: \[left out\]/);
      assert.doesNotMatch(
        sent(),
        /hearing|example\.test|Leading together|f1000000/,
      );

      // The same request again is answered from the record.
      const again = await ask(plan);
      assert.deepEqual(again.data, drafted.data);
      assert.equal(script.calls.length, 1);
      const changed = await ask({ ...plan, note: 'Something else' });
      assert.equal(changed.response.status, 409);
      const one = { path: { ...params.path, requestId } };
      const read = await client.GET(`${help}/requests/{requestId}`, {
        headers,
        params: one,
      });
      assert.deepEqual(read.data, drafted.data);

      // A learner's name stops it before anything is sent, and it counts.
      const named = await ask({
        subjectId: classId,
        note: 'Something for RIVERS, Dana to do',
      });
      assert.equal(named.data?.failure, 'names_a_person');
      assert.deepEqual(named.data?.drafts, []);
      assert.equal(script.calls.length, 1);
      const after = await client.GET(help, { headers, params });
      assert.equal(after.data?.left, 38);

      // What went wrong is said, never made up.
      for (const [failure, answer] of [
        ['refused', new AiProviderError('refused')],
        ['busy', new AiProviderError('rate_limited')],
        ['unavailable', new AiProviderError('denied')],
        ['uncertain', new AiProviderError('unavailable')],
        ['unusable', { steps: 'Nobody asked for this' }],
      ] as const) {
        script.answer(answer);
        const failed = await ask({ subjectId: classId });
        assert.equal(failed.data?.state, 'failed', failure);
        assert.equal(failed.data?.failure, failure);
        assert.deepEqual(failed.data?.drafts, []);
      }

      // Nothing to work with is refused before it is counted.
      await status(ask({ subjectId: classId, note: '' }), 400, 'no words');
      await status(
        ask({ subjectId: classId, action: 'shorten' }),
        400,
        'nothing to shorten',
      );
      await status(
        ask({ subjectId: classId, wanted: ['headline'] }),
        400,
        'a field of another form',
      );
      await status(
        ask({ subjectId: classId, notAboutALearner: false as true }),
        400,
        'not confirmed',
      );

      // Without a provider nothing is recorded and the answer says so.
      const off = without.client;
      without.credentials.replace(tess.credential ?? '');
      const none = await off.GET(help, { headers, params });
      assert.deepEqual(none.data, {
        available: false,
        provider: null,
        left: 0,
      });
      assert.equal(
        await status(ask({ subjectId: classId }, off), 503, 'no provider'),
        'writing_help_unavailable',
      );

      // A teacher writes lesson plans, not programs or websites.
      const before403 = script.calls.length;
      await status(
        ask({ kind: 'program', wanted: ['summary'] }),
        404,
        'program',
      );
      await status(
        ask({
          kind: 'website',
          subjectId: siteId,
          operationId: harbor.operationId,
          wanted: ['about'],
        }),
        404,
        'website',
      );

      // A learner may ask for nothing, and sees nobody's draft.
      as(dana);
      await status(ask({ subjectId: classId }), 404, 'learner');
      const others = await client.GET(`${help}/requests/{requestId}`, {
        headers,
        params: one,
      });
      assert.ok(others.response.status === 404);
      api.credentials.replace('');
      await status(client.GET(help, { headers, params }), 401, 'signed out');
      await status(ask({ subjectId: classId }), 401, 'signed out');
      assert.equal(script.calls.length, before403);

      // An administrator writes programs and the website.
      as(administrator);
      const hidden = await client.GET(`${help}/requests/{requestId}`, {
        headers,
        params: one,
      });
      assert.equal(hidden.response.status, 404);
      script.answer({ description: 'Learn to lead where you live.' });
      const fresh = await ask({
        kind: 'program',
        wanted: ['description'],
        note: 'Leading in a neighborhood',
      });
      assert.equal(fresh.data?.state, 'ready', JSON.stringify(fresh));
      const created = await client.POST(
        '/api/v1/organizations/{organizationId}/configured-programs',
        {
          headers,
          params,
          body: {
            blueprintVersionId: null,
            title: 'Neighborhood leaders',
            description: 'Lead where you live.',
            audience: {
              audience: 'adults',
              minorBasis: null,
              minorBands: [],
              adultBands: ['adult_core'],
              customMinAge: null,
              customMaxAge: null,
              ageMeasuredOn: 'program_start',
              ageCutoffDate: null,
              familyParticipation: 'none',
              ageExceptionsAllowed: false,
            },
            idempotencyKey: 'neighborhood-leaders',
          },
        },
      );
      assert.equal(created.response.status, 200, JSON.stringify(created.error));
      script.answer({ summary: 'Lead where you live, in 9 weeks.' });
      const page = await ask({
        kind: 'program',
        subjectId: created.data?.programId ?? '',
        wanted: ['summary'],
        note: '',
      });
      assert.equal(page.data?.state, 'ready', JSON.stringify(page));
      assert.match(sent(), /Neighborhood leaders/);
      assert.match(
        page.data?.basedOn[0] ?? '',
        /^What Program Studio has saved: program name, description, who it is for/,
      );
      assert.equal(
        page.data?.check[0],
        'These figures are not in what you gave: 9.',
      );
      script.answer({ about: 'A place to learn.' });
      const website = await ask({
        kind: 'website',
        subjectId: siteId,
        operationId: harbor.operationId,
        action: 'improve',
        wanted: ['about'],
        written: [{ name: 'about', text: 'A place for learning.' }],
        note: '',
      });
      assert.equal(website.data?.state, 'ready', JSON.stringify(website));

      // A document's own words are read; a file that can't be read says so.
      const word = await uploadDocument(api, files, {
        ...harbor,
        title: 'Opening checklist',
        bytes: makeDocx(p('Order chairs by Monday.') + p('Call the caterer.')),
        contentType: DOCX_MEDIA_TYPE,
        key: 'checklist',
      });
      script.answer({ text: '- Order chairs by Monday' });
      const document = {
        kind: 'document',
        action: 'to_do',
        wanted: ['text'],
        note: '',
      } satisfies Partial<Ask>;
      const listed = await ask({ ...document, subjectId: word.versionId });
      assert.equal(listed.data?.state, 'ready', JSON.stringify(listed));
      assert.match(sent(), /Order chairs by Monday\./);
      assert.deepEqual(listed.data?.basedOn, [
        '“Opening checklist”, version 1',
      ]);
      const list = await uploadDocument(api, files, {
        ...harbor,
        title: 'Roster',
        bytes: makeDocx(p('Rivers, Dana')),
        contentType: DOCX_MEDIA_TYPE,
        key: 'roster',
      });
      const calls = script.calls.length;
      const roster = await ask({ ...document, subjectId: list.versionId });
      assert.equal(roster.data?.failure, 'names_a_person');
      const pdf = await uploadDocument(api, files, {
        ...harbor,
        title: 'Scan',
        bytes: Buffer.from('%PDF-1.7 fixture'),
        key: 'scan',
      });
      assert.equal(
        await status(
          ask({ ...document, subjectId: pdf.versionId }),
          422,
          'a file that cannot be read',
        ),
        'document_not_readable',
      );
      as(tess);
      const foreign = await ask({ ...document, subjectId: word.versionId });
      assert.equal(foreign.response.status, 404, JSON.stringify(foreign));
      assert.equal(script.calls.length, calls);
    } finally {
      await without.close();
      await api.close();
      downloads.close();
    }
  },
);
