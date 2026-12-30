import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createBecomunaClient } from '@becomuna/sdk';
import { createDatabase } from '../../src/foundation/database.js';
import type {
  EmailMessage,
  EmailProvider,
} from '../../src/modules/communications/email-provider.js';
import { runDispatchPass } from '../../src/modules/communications/dispatch-pass.js';
import {
  accountMailbox,
  createAccount,
  offerProgram,
} from './support/builders.js';
import { ageReferenceEmail } from './support/notification-email.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

const OPERATION = 'f1000000-0000-4000-8000-000000000006';
const PASTOR = 'pastor.lee@church.example.test';

void test(
  'a program asks its own questions, and a pastor writes a reference without an account',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const database = 'becomuna_test_application_references';
    const api = await startDisposableApi({ database, app: mailbox.options });
    const mail: EmailMessage[] = [];
    let sent = 0;
    const provider: EmailProvider = {
      name: 'controlled',
      send(input) {
        sent += 1;
        // Notices to people with accounts go out in the same pass.
        if (input.to === PASTOR) mail.push(input);
        return Promise.resolve({
          state: 'accepted',
          provider: 'controlled',
          reference: `controlled-reference-${sent}`,
        });
      },
    };
    // The API login takes this role for a sending pass.
    api.database.read(
      `GRANT becomuna_api_email TO becomuna_api_runtime WITH INHERIT FALSE, SET TRUE`,
    );
    const sender = createDatabase({
      connectionString: api.database.runtimeUrl,
      databaseName: database,
      runtimeRole: 'becomuna_api_runtime',
      appRole: 'becomuna_api_email',
      poolMax: 1,
    });
    const send = async () => {
      const pass = await runDispatchPass(sender, {
        provider,
        origin: 'https://app.example.test',
        notifications: {
          sender: 'notify@example.test',
          origin: 'https://app.example.test',
        },
        limit: 100,
      });
      return pass.guestInvitations?.accepted;
    };
    try {
      const { client, signIn } = api;
      const read = api.database.read;
      const account = (email: string, givenName: string) =>
        createAccount(api, mailbox, {
          email,
          purpose: 'personal',
          givenName,
          familyName: 'Hopper',
        });
      const applicant = await account('ada@example.test', 'Ada');
      const stranger = await account('stranger@example.test', 'Sam');
      const asApplicant = () => {
        api.credentials.replace(applicant.credential ?? '');
        return Promise.resolve();
      };
      const asStranger = () => {
        api.credentials.replace(stranger.credential ?? '');
        return Promise.resolve();
      };
      const others = [asStranger, () => signIn('outsider')];

      await signIn('staff-a');
      const { deploymentId } = await offerProgram(api, {
        operationId: OPERATION,
        title: 'Theology degree',
        key: 'theology-degree',
      });
      const program = { params: { path: { deploymentId } } };
      const requirementsPath =
        '/api/v1/deployments/{deploymentId}/admission-requirements';
      const requirements = () => client.GET(requirementsPath, program);
      const testimony = {
        prompt: 'What is your testimony?',
        kind: 'long' as const,
        options: [],
        required: true,
      };
      const degree = {
        prompt: 'Degree sought',
        kind: 'choice' as const,
        options: ['Associate', 'Bachelor'],
        required: true,
      };
      const set = (
        expectedRevision: number,
        questions: ((typeof testimony | typeof degree) & {
          options: string[];
        })[],
      ) =>
        client.PUT(requirementsPath, {
          ...program,
          body: {
            expectedRevision,
            questions,
            referencesRequired: 1,
            referenceGuidance: 'Tell us how they serve in your church.',
          },
        });
      assert.equal((await requirements()).data?.revision, 0);
      assert.equal(
        (await set(0, [{ ...degree, options: ['Associate'] }])).response.status,
        422,
      );
      const saved = await set(0, [testimony, degree]);
      assert.equal(saved.response.status, 200, JSON.stringify(saved.error));
      assert.equal(saved.data?.revision, 1);
      assert.deepEqual(
        (await set(0, [testimony, degree])).data,
        saved.data,
        'the same save again changes nothing',
      );
      assert.equal((await set(0, [degree])).response.status, 409);

      await asApplicant();
      assert.equal((await requirements()).response.status, 404);
      assert.equal((await set(1, [])).response.status, 404);
      const draft = await client.POST('/api/v1/application-drafts', {
        body: {
          deploymentId,
          personId: applicant.personId,
          idempotencyKey: 'ada-application',
        },
      });
      const applicationId = draft.data?.applicationId ?? '';
      assert.ok(applicationId, JSON.stringify(draft.error));
      const own = { params: { path: { applicationId } } };
      const questions = () =>
        client.GET('/api/v1/applications/{applicationId}/questions', own);
      const asked = (await questions()).data?.items ?? [];
      assert.deepEqual(
        asked.map((item) => [item.prompt, item.required, item.answer]),
        [
          ['What is your testimony?', true, null],
          ['Degree sought', true, null],
        ],
      );
      const save = (
        expectedRevision: number,
        signedName: string | null,
        given?: (string | null)[],
      ) =>
        client.PUT('/api/v1/applications/{applicationId}/details', {
          ...own,
          body: {
            expectedRevision,
            yearLevel: null,
            previousSchool: null,
            homeAddress: '1 Beale Street',
            contactPhone: '555 0100',
            emergencyName: 'Kin Hopper',
            emergencyPhone: '555 0101',
            message: null,
            signedName,
            ...(given
              ? {
                  answers: asked.map((item, n) => ({
                    questionId: item.questionId,
                    answer: given[n] ?? null,
                  })),
                }
              : {}),
          },
        });
      const submit = () =>
        client.POST('/api/v1/applications/{applicationId}/submission', own);
      const unsigned = await save(0, 'Ada Hopper', ['I believed at nine.']);
      assert.equal(unsigned.response.status, 422);
      assert.match(unsigned.error?.message ?? '', /every required question/);
      assert.equal((await submit()).response.status, 422);
      assert.equal(
        (await save(0, null, ['Yes', 'Doctorate'])).response.status,
        422,
      );
      const full = ['I believed at nine.', 'Bachelor'];
      assert.ok((await save(0, 'Ada Hopper', full)).data?.signedAt);
      assert.equal(
        (await save(1, null, ['I believed at ten.', 'Bachelor'])).data
          ?.signedAt,
        null,
        'a changed answer needs a new signature',
      );
      assert.ok((await save(2, 'Ada Hopper', full)).data?.signedAt);
      // Without a list the answers stay.
      assert.ok((await save(3, 'Ada Hopper')).data?.signedAt);
      assert.equal((await questions()).data?.items[1]?.answer, 'Bachelor');

      // References.
      const referencesPath = '/api/v1/applications/{applicationId}/references';
      const references = () => client.GET(referencesPath, own);
      const ask = (email: string, idempotencyKey: string) =>
        client.POST(referencesPath, {
          ...own,
          body: {
            name: 'Pastor Lee',
            email,
            relationship: 'pastor',
            idempotencyKey: `reference-${idempotencyKey}`,
          },
        });
      const act = (referenceId: string, action: 'reminder' | 'withdrawal') =>
        client.POST(
          `/api/v1/applications/{applicationId}/references/{referenceId}/${action}`,
          { params: { path: { applicationId, referenceId } } },
        );
      const checklist = async () =>
        (
          await client.GET(
            '/api/v1/applications/{applicationId}/checklist',
            own,
          )
        ).data?.items.find((item) => item.item === 'references')?.status;
      assert.equal(await checklist(), 'todo');
      assert.equal(
        (await ask('ada@example.test', 'self')).response.status,
        422,
      );
      const wrong = await ask('wrong@church.example.test', 'wrong');
      assert.equal(wrong.response.status, 200, JSON.stringify(wrong.error));
      assert.equal(
        (await act(wrong.data?.items[0]?.referenceId ?? '', 'withdrawal')).data
          ?.items.length,
        0,
      );
      const asking = await ask(PASTOR.toUpperCase(), 'pastor');
      assert.deepEqual((await ask(PASTOR, 'pastor')).data, asking.data);
      assert.equal((await ask(PASTOR, 'again')).response.status, 422);
      const referenceId = asking.data?.items[0]?.referenceId ?? '';
      assert.equal(asking.data?.items[0]?.emailState, 'queued');
      assert.equal((await act(referenceId, 'reminder')).response.status, 422);
      assert.equal(await checklist(), 'waiting');
      for (const other of others) {
        await other();
        assert.equal((await questions()).response.status, 404);
        assert.equal((await references()).response.status, 404);
        assert.equal((await ask(PASTOR, 'theirs')).response.status, 404);
        assert.equal((await act(referenceId, 'reminder')).response.status, 404);
        assert.equal(
          (await act(referenceId, 'withdrawal')).response.status,
          404,
        );
      }

      // Only the person still asked is emailed, by the API's own sender.
      assert.equal(await send(), 1);
      const token = read(
        `SELECT access_token FROM application_references WHERE id='${referenceId}'`,
      ).trim();
      assert.equal(mail[0]?.to, PASTOR);
      assert.equal(mail[0]?.subject, 'Reference for Ada Hopper');
      assert.ok(
        mail[0]?.text.includes(
          `https://app.example.test/application-references/${token}`,
        ),
      );
      await asApplicant();
      assert.ok(!JSON.stringify((await references()).data).includes(token));
      assert.equal((await references()).data?.items[0]?.emailState, 'sent');
      ageReferenceEmail(read, referenceId, 4);
      assert.equal((await act(referenceId, 'reminder')).response.status, 200);
      assert.equal(await send(), 1);
      assert.equal(mail[1]?.subject, 'Reminder: reference for Ada Hopper');
      assert.equal((await submit()).response.status, 200);

      // The pastor has a link and no account.
      const visitor = createBecomunaClient({ baseUrl: api.baseUrl });
      const linkOf = (value: string) => ({
        params: { path: { token: value } },
      });
      const requestPath = '/api/v1/public/application-references/{token}';
      const opened = await visitor.GET(requestPath, linkOf(token));
      assert.equal(
        opened.response.headers.get('cache-control'),
        'private, no-store',
      );
      assert.equal(opened.data?.applicantName, 'Ada Hopper');
      assert.equal(
        opened.data?.guidance,
        'Tell us how they serve in your church.',
      );
      assert.equal(opened.data?.canRespond, true);
      const answer = (
        value: string,
        statement: string | null = 'She leads our choir.',
      ) =>
        visitor.PUT(`${requestPath}/response`, {
          ...linkOf(value),
          body: {
            reference:
              statement === null
                ? null
                : {
                    name: 'Lee Grant',
                    role: 'Pastor, Hope Church',
                    knownFor: 'Nine years, as her pastor',
                    recommendation: 'strongly',
                    statement,
                  },
          },
        });
      for (const unknown of [
        await visitor.GET(requestPath, linkOf(randomUUID())),
        await answer(randomUUID()),
      ])
        assert.equal(unknown.response.status, 404);
      assert.equal((await answer(token, '  ')).response.status, 422);
      const answered = await answer(token);
      assert.equal(answered.response.status, 200);
      assert.equal(
        answered.data?.state,
        'received',
        JSON.stringify(answered.error),
      );
      assert.ok(!JSON.stringify(answered.data).includes('choir'));
      assert.equal((await answer(token)).response.status, 200);
      assert.equal((await answer(token, 'Changed.')).response.status, 422);
      assert.equal((await answer(token, null)).response.status, 422);

      // The applicant sees that it arrived; staff read it.
      const seen = (await references()).data?.items[0];
      assert.equal(seen?.state, 'received');
      assert.equal(seen?.response, null);
      assert.equal(await checklist(), 'done');
      assert.equal((await act(referenceId, 'withdrawal')).response.status, 422);
      await signIn('staff-a');
      assert.equal(
        (await references()).data?.items[0]?.response?.statement,
        'She leads our choir.',
      );
      assert.equal((await questions()).data?.items[0]?.answer, full[0]);

      // A link also stops this email for good.
      assert.equal(
        (
          await visitor.POST(
            '/api/v1/public/event-invitation-email-stops/{token}',
            linkOf(token),
          )
        ).response.status,
        204,
      );
      assert.equal(
        read(
          `SELECT becomuna_auth.calendar_guest_reachable('${PASTOR}')`,
        ).trim(),
        'f',
      );
    } finally {
      await sender.close();
      await api.close();
    }
  },
);
