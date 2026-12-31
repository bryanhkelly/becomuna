import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  accountMailbox,
  appointTeacher,
  approveLaunch,
  approveProgram,
  createAccount,
  createTeenager,
  foundSite,
  giveOrganizationRole,
  joinClass,
  offerProgram,
  openClass,
  platformOperator,
} from './support/builders.js';
import { curriculumStore } from './support/curriculum-package.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

/** The data of an accepted request, or its refusal as the failure. */
function accepted<T>(result: { data?: T | undefined; error?: unknown }): T {
  assert.ok(result.data, JSON.stringify(result.error));
  return result.data;
}

void test(
  'Two adults send each other files in a private conversation; nobody else opens them, and a conversation with someone who may be under 18 takes none',
  disposableRun,
  async () => {
    const store = curriculumStore();
    const mailbox = accountMailbox();
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({
        database: 'becomuna_test_message_files',
        poolMax: 2,
        app: { ...store.options, ...mailbox.options },
      });
      store.start();
      const { client, credentials } = api;
      const as = (person: { credential: string }) =>
        credentials.replace(person.credential);
      const founder = await foundSite(api, mailbox, {
        email: 'founder@example.test',
        siteName: 'Message Site',
      });
      await approveLaunch(api, founder, await platformOperator(api));
      const { organizationId, operationId } = founder;
      const headers = { 'X-Becomuna-Organization': organizationId };
      const account = async (email: string, givenName: string) => {
        const { personId, credential } = await createAccount(api!, mailbox, {
          email,
          purpose: 'personal',
          givenName,
          familyName: 'Hopper',
        });
        return { personId, credential: credential ?? '' };
      };
      const teacher = await account('teacher@example.test', 'Grace');
      const colleague = await account('colleague@example.test', 'Mary');
      const learner = await account('learner@example.test', 'Ada');
      const family = await createTeenager(api, mailbox, {
        familyName: 'Lovelace',
        teenager: { email: 'teen@example.test', givenName: 'Lena' },
        parent: { email: 'parent@example.test', givenName: 'Gwen' },
      });
      await giveOrganizationRole(api, {
        organizationId,
        roleCode: 'registrar',
        administrator: founder,
        person: founder,
      });
      as(founder);
      const { deploymentId } = await offerProgram(api, {
        operationId,
        title: 'Pottery',
        key: 'message-files',
      });
      const { classId } = await openClass(api, {
        deploymentId,
        title: 'Clay',
        key: 'message-files',
      });
      for (const person of [teacher, colleague])
        await appointTeacher(api, {
          organizationId,
          operationId,
          classId,
          administrator: founder,
          teacher: person,
        });
      await approveProgram(api, family, deploymentId);
      for (const person of [learner, family.teenager]) {
        as(person);
        await joinClass(api, {
          classId,
          personId: person.personId,
          key: `message-files-${person.personId}`,
        });
      }

      const start = async (recipientId: string) =>
        accepted(
          await client.POST(
            '/api/v1/organizations/{organizationId}/private-threads',
            {
              headers,
              params: { path: { organizationId } },
              body: {
                recipientId,
                subject: 'Clay',
                body: 'Hello',
                idempotencyKey: randomUUID(),
              },
            },
          ),
        ).threadId;
      const list = (threadId: string) =>
        client.GET('/api/v1/me/communication-threads/{threadId}/files', {
          headers,
          params: { path: { threadId } },
        });
      const reserve = (
        threadId: string,
        bytes: Buffer,
        idempotencyKey: string,
      ) =>
        client.POST(
          '/api/v1/me/communication-threads/{threadId}/files/uploads',
          {
            headers,
            params: { path: { threadId } },
            body: {
              fileName: 'glaze list.pdf',
              contentType: 'application/pdf',
              size: bytes.length,
              sha256: store.hold(bytes, 'application/pdf'),
              idempotencyKey,
            },
          },
        );
      const finish = (threadId: string, fileId: string) =>
        client.POST(
          '/api/v1/me/communication-threads/{threadId}/files/{fileId}/finish',
          { headers, params: { path: { threadId, fileId } } },
        );
      const open = (threadId: string, fileId: string) =>
        client.GET(
          '/api/v1/me/communication-threads/{threadId}/files/{fileId}/file',
          { headers, params: { path: { threadId, fileId } } },
        );
      const send = (
        threadId: string,
        fileIds: string[],
        idempotencyKey: string,
      ) =>
        client.POST('/api/v1/me/communication-threads/{threadId}/messages', {
          headers,
          params: { path: { threadId } },
          body: { body: 'Here it is.', fileIds, idempotencyKey },
        });
      const bytes = Buffer.from('%PDF-1.4 glaze list');

      as(teacher);
      const threadId = await start(founder.personId);
      assert.deepEqual(accepted(await list(threadId)), {
        canSend: true,
        complete: true,
        items: [],
      });
      const reserved = accepted(
        await reserve(threadId, bytes, 'file-key-glaze'),
      );
      const fileId = reserved.uploadId;
      assert.equal(
        accepted(await reserve(threadId, bytes, 'file-key-glaze')).uploadId,
        fileId,
      );
      // It cannot be sent before it was checked, and the other cannot see it.
      assert.equal(
        (await send(threadId, [fileId], 'file-key-too-soon')).response.status,
        422,
      );
      as(founder);
      assert.equal((await finish(threadId, fileId)).response.status, 404);
      as(teacher);
      assert.equal(
        accepted(await finish(threadId, fileId)).name,
        'glaze list.pdf',
      );
      assert.equal((await open(threadId, fileId)).response.status, 404);
      as(founder);
      assert.deepEqual(accepted(await list(threadId)).items, []);
      assert.equal(
        (await send(threadId, [fileId], 'file-key-not-mine')).response.status,
        422,
      );

      as(teacher);
      const sent = accepted(await send(threadId, [fileId], 'glaze-message'));
      assert.deepEqual(
        accepted(await send(threadId, [fileId], 'glaze-message')),
        sent,
      );
      as(founder);
      assert.deepEqual(accepted(await list(threadId)).items, [
        {
          fileId,
          messageId: sent.messageId,
          name: 'glaze list.pdf',
          contentType: 'application/pdf',
          size: bytes.length,
        },
      ]);
      const opened = await open(threadId, fileId);
      assert.deepEqual(store.open(accepted(opened).url), bytes);
      assert.match(
        opened.response.headers.get('cache-control') ?? '',
        /no-store/,
      );
      // A sent message has one set of files, and one that failed left none.
      const history = accepted(
        await client.GET(
          '/api/v1/me/communication-threads/{threadId}/messages',
          { headers, params: { path: { threadId }, query: { limit: 50 } } },
        ),
      );
      assert.equal(history.items.length, 2);

      // Nobody outside the conversation, and nobody signed out.
      for (const person of [colleague, learner]) {
        as(person);
        for (const refused of [
          await list(threadId),
          await reserve(threadId, bytes, 'file-key-outside'),
          await finish(threadId, fileId),
          await open(threadId, fileId),
          await send(threadId, [fileId], 'file-key-outside'),
        ])
          assert.equal(refused.response.status, 404);
      }
      credentials.replace('');
      for (const refused of [
        await list(threadId),
        await reserve(threadId, bytes, 'file-key-signed-out'),
        await finish(threadId, fileId),
        await open(threadId, fileId),
      ])
        assert.equal(refused.response.status, 401);

      // An adult learner may, as their school's record says.
      as(teacher);
      const learnerThread = await start(learner.personId);
      assert.equal(accepted(await list(learnerThread)).canSend, true);
      accepted(await reserve(learnerThread, bytes, 'file-key-learner'));

      const teenThread = await start(family.teenager.personId);
      for (const person of [teacher, family.teenager]) {
        as(person);
        assert.equal(accepted(await list(teenThread)).canSend, false);
        const refused = await reserve(teenThread, bytes, 'file-key-teen');
        assert.equal(refused.response.status, 422);
        assert.match(refused.error?.message ?? '', /between two adults/);
        assert.equal(
          (await send(teenThread, [fileId], 'file-key-teen')).response.status,
          422,
        );
      }
    } finally {
      store.stop();
      await api?.close();
    }
  },
);
