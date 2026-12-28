import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import { createR2Storage } from '../../src/modules/files/storage.js';
import {
  accountMailbox,
  createAccount,
  offerProgram,
  openClass,
} from './support/builders.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

const HARBOR = {
  organizationId: 'f1000000-0000-4000-8000-000000000001',
  operationId: 'f1000000-0000-4000-8000-000000000006',
};

void test(
  'an application carries signed details and reviewed documents, staff enter an applicant, and an enrollment ends',
  disposableRun,
  async () => {
    const bytes = Buffer.from('%PDF-1.7 fixture');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    let verdict: 'clean' | 'infected' = 'clean';
    const fileStorage = createR2Storage(
      {
        accountId: 'a'.repeat(32),
        bucket: 'test-private',
        accessKeyId: 'test-key',
        secretAccessKey: 'test-secret',
        namespace: 'isolated-test',
      },
      () =>
        Promise.resolve(
          new Response(new Uint8Array(bytes), {
            headers: {
              'Content-Length': String(bytes.length),
              'Content-Type': 'application/pdf',
            },
          }),
        ),
    );
    const mailbox = accountMailbox();
    const api = await startDisposableApi({
      database: 'becomuna_test_admission_records',
      app: {
        ...mailbox.options,
        fileStorage,
        fileScanner: {
          scan: (object) =>
            Promise.resolve({
              provider: 'fixture-scanner',
              reference: 'fixture-receipt',
              sha256: object.sha256,
              verdict,
            }),
        },
      },
    });
    try {
      const { client, signIn } = api;
      const read = api.database.read;
      const as = (session: { credential?: string | null }) =>
        api.credentials.replace(session.credential ?? '');
      const account = (email: string) =>
        createAccount(api, mailbox, {
          email,
          purpose: 'family',
          givenName: 'Grace',
          familyName: 'Hopper',
        });
      const family = await account('family@example.test');
      const stranger = await account('stranger@example.test');
      const asFamily = () => Promise.resolve(as(family));
      const asStranger = () => Promise.resolve(as(stranger));
      const asOther = () => signIn('outsider');
      const { operationId } = HARBOR;
      await signIn('staff-a');
      const { deploymentId } = await offerProgram(api, {
        operationId,
        title: 'Grade 4',
        key: 'grade-four',
      });
      const birth = new Date();
      birth.setUTCFullYear(birth.getUTCFullYear() - 9);
      const birthDate = birth.toISOString().slice(0, 10);

      as(family);
      const child = await client.PUT('/api/v1/me/children/{declarationId}', {
        params: { path: { declarationId: randomUUID() } },
        body: {
          givenName: 'Lena',
          familyName: 'Hopper',
          birthDate,
          relationship: 'parent',
        },
      });
      const personId = child.data?.personId ?? '';
      const draft = await client.POST('/api/v1/application-drafts', {
        body: { deploymentId, personId, idempotencyKey: 'lena-application' },
      });
      const applicationId = draft.data?.applicationId ?? '';
      const path = { applicationId };
      // No registration window is open: only someone who applied reads the program.
      const readProgram = () =>
        client.GET('/api/v1/deployments/{deploymentId}', {
          params: { path: { deploymentId } },
        });
      assert.equal((await readProgram()).response.status, 200);

      // Details: saved while a draft, signed once complete, and any change
      // removes the signature.
      const details = () =>
        client.GET('/api/v1/applications/{applicationId}/details', {
          params: { path },
        });
      const answers = {
        yearLevel: 'Grade 4',
        previousSchool: null,
        homeAddress: '1 Harbor Street',
        contactPhone: '555 0100',
        emergencyName: 'Alan Hopper',
        emergencyPhone: '555 0101',
        message: null,
      };
      const save = (
        expectedRevision: number,
        signedName: string | null,
        change: Partial<typeof answers> | { homeAddress: null } = {},
      ) =>
        client.PUT('/api/v1/applications/{applicationId}/details', {
          params: { path },
          body: { expectedRevision, ...answers, ...change, signedName },
        });
      const empty = await details();
      assert.equal(empty.data?.revision, 0);
      assert.equal(empty.data?.editable, true);
      assert.equal(empty.data?.maySign, true);
      assert.equal(
        (await save(0, 'Grace Hopper', { homeAddress: null })).response.status,
        422,
      );
      const signed = await save(0, 'Grace Hopper');
      assert.equal(signed.response.status, 200, JSON.stringify(signed.error));
      assert.ok(signed.data?.signedAt);
      assert.deepEqual((await save(0, 'Grace Hopper')).data, signed.data);
      assert.equal(
        (await save(0, null, { yearLevel: 'Grade 5' })).response.status,
        409,
      );
      assert.equal((await save(1, null)).data?.signedAt, null);
      assert.equal((await details()).data?.signedName, null);

      // Staff fill in answers from a paper form; only the family signs.
      await signIn('staff-a');
      assert.equal((await save(2, 'Rosa Registrar')).response.status, 422);
      assert.equal(
        (await save(2, null, { yearLevel: 'Grade 5' })).data?.revision,
        3,
      );
      for (const outsider of [asStranger, asOther]) {
        await outsider();
        assert.equal((await details()).response.status, 404);
        assert.equal((await save(3, null)).response.status, 404);
      }
      as(family);
      assert.ok((await save(3, 'Grace Hopper')).data?.signedAt);

      // Documents: listed only once the stored file is verified and clean.
      const list = () =>
        client.GET('/api/v1/applications/{applicationId}/documents', {
          params: { path },
        });
      const reserve = (idempotencyKey: string) =>
        client.POST('/api/v1/applications/{applicationId}/documents/uploads', {
          params: { path },
          body: {
            idempotencyKey,
            kind: 'proof_of_age',
            fileName: 'Birth certificate.pdf',
            contentType: 'application/pdf',
            size: bytes.length,
            sha256,
          },
        });
      const document = (documentId: string) => ({
        params: { path: { applicationId, documentId } },
      });
      const finish = (documentId: string) =>
        client.POST(
          '/api/v1/applications/{applicationId}/documents/{documentId}/finish',
          document(documentId),
        );
      const open = (documentId: string) =>
        client.GET(
          '/api/v1/applications/{applicationId}/documents/{documentId}/file',
          document(documentId),
        );
      const remove = (documentId: string) =>
        client.POST(
          '/api/v1/applications/{applicationId}/documents/{documentId}/removal',
          document(documentId),
        );
      const review = (
        documentId: string,
        state: 'accepted' | 'rejected',
        note: string | null,
      ) =>
        client.PUT(
          '/api/v1/applications/{applicationId}/documents/{documentId}/review',
          { ...document(documentId), body: { state, note } },
        );
      const reserved = await reserve('birth-certificate');
      assert.equal(
        reserved.response.status,
        200,
        JSON.stringify(reserved.error),
      );
      assert.ok(reserved.data?.upload?.url);
      const documentId = reserved.data?.uploadId ?? '';
      assert.equal(
        (await reserve('birth-certificate')).data?.uploadId,
        documentId,
      );
      assert.deepEqual((await list()).data?.items, []);
      assert.equal((await open(documentId)).response.status, 404);
      verdict = 'infected';
      assert.equal((await finish(documentId)).response.status, 422);
      assert.deepEqual((await list()).data?.items, []);
      verdict = 'clean';
      const finished = await finish(documentId);
      assert.equal(
        finished.response.status,
        200,
        JSON.stringify(finished.error),
      );
      assert.equal((await finish(documentId)).response.status, 200);
      assert.equal((await list()).data?.items[0]?.reviewState, 'pending');
      assert.ok((await open(documentId)).data?.url);
      // The family does not review its own document.
      assert.equal(
        (await review(documentId, 'accepted', null)).response.status,
        404,
      );
      for (const outsider of [asStranger, asOther]) {
        await outsider();
        assert.equal((await list()).response.status, 404);
        assert.equal((await open(documentId)).response.status, 404);
        assert.equal((await reserve('their-attempt')).response.status, 404);
        assert.equal((await remove(documentId)).response.status, 404);
        assert.equal(
          (await review(documentId, 'accepted', null)).response.status,
          404,
        );
      }
      await signIn('staff-a');
      assert.ok((await open(documentId)).data?.url);
      assert.equal((await finish(documentId)).response.status, 404);
      assert.equal(
        (await review(documentId, 'rejected', null)).response.status,
        422,
      );
      await review(documentId, 'rejected', 'The page is cut off.');
      as(family);
      assert.equal(
        (await list()).data?.items[0]?.reviewNote,
        'The page is cut off.',
      );
      assert.equal((await remove(documentId)).response.status, 200);
      assert.equal((await remove(documentId)).response.status, 200);
      assert.deepEqual((await list()).data?.items, []);
      const second = (await reserve('second-copy')).data?.uploadId ?? '';
      await finish(second);
      await signIn('staff-a');
      assert.equal(
        (await review(second, 'accepted', null)).data?.reviewState,
        'accepted',
      );
      as(family);
      assert.equal((await remove(second)).response.status, 422);

      // The ordinary file commands never turn a document into a shared asset,
      // even for staff who added it themselves.
      await signIn('staff-a');
      const scanned = (await reserve('scanned-by-staff')).data?.uploadId ?? '';
      const shared = await client.POST(
        '/api/v1/operations/{operationId}/files/uploads/{uploadId}/activate',
        { params: { path: { operationId, uploadId: scanned } } },
      );
      assert.ok(shared.response.status >= 400);
      assert.equal(
        read(
          `SELECT count(*) FROM file_upload_intents WHERE id='${scanned}' AND activated_asset_id IS NULL`,
        ),
        '1',
      );
      assert.equal((await remove(scanned)).response.status, 200);
      as(family);

      // Once submitted, the answers are fixed.
      const submitted = await client.POST(
        '/api/v1/applications/{applicationId}/submission',
        { params: { path } },
      );
      assert.equal(submitted.data?.state, 'submitted');
      assert.equal((await details()).data?.editable, false);
      assert.equal((await save(4, null)).response.status, 422);

      // Staff enter an applicant with no account. The same person again is
      // refused, as is anyone without enrollment authority there.
      const enter = (idempotencyKey: string, givenName = 'Ada') =>
        client.POST('/api/v1/operations/{operationId}/applicants', {
          headers: { 'x-becomuna-operation': operationId },
          params: { path: { operationId } },
          body: {
            deploymentId,
            givenName,
            familyName: 'Walk-in',
            birthDate,
            idempotencyKey,
          },
        });
      assert.notEqual((await enter('family-attempt')).response.status, 200);
      await signIn('outsider');
      assert.notEqual((await enter('other-attempt')).response.status, 200);
      await signIn('staff-a');
      const entered = await enter('ada-walk-in');
      assert.equal(entered.response.status, 200, JSON.stringify(entered.error));
      assert.equal(entered.data?.state, 'draft');
      assert.deepEqual((await enter('ada-walk-in')).data, entered.data);
      assert.equal((await enter('ada-walk-in', 'Eva')).response.status, 409);
      assert.equal((await enter('ada-again')).response.status, 409);

      // Leaving the program ends every place and offers the seat on.
      const { classId } = await openClass(api, {
        deploymentId,
        title: 'Mathematics',
        key: 'grade-four-math',
        capacity: 1,
      });
      const placed = await client.POST('/api/v1/class-enrollments', {
        body: {
          personId,
          classId,
          creditMode: 'noncredit',
          idempotencyKey: 'lena-mathematics',
        },
      });
      assert.equal(placed.response.status, 200, JSON.stringify(placed.error));
      const enrollmentId = read(
        `SELECT enrollment_id FROM class_enrollments WHERE class_id='${classId}' AND person_id='${personId}'`,
      );
      as(stranger);
      const queued = await client.POST('/api/v1/waitlist-entries', {
        body: {
          personId: stranger.personId,
          classId,
          creditMode: 'noncredit',
          idempotencyKey: 'stranger-waits',
        },
      });
      assert.equal(queued.response.status, 200, JSON.stringify(queued.error));
      await signIn('staff-a');
      const exit = (
        kind: 'withdrawn' | 'transferred',
        destination: string | null,
        idempotencyKey = 'lena-leaves',
      ) =>
        client.POST('/api/v1/enrollments/{enrollmentId}/exit', {
          params: { path: { enrollmentId } },
          body: {
            kind,
            reason: 'The family is moving.',
            destination,
            idempotencyKey,
          },
        });
      assert.equal((await exit('transferred', null)).response.status, 422);
      for (const outsider of [asFamily, asOther]) {
        await outsider();
        assert.equal(
          (await exit('transferred', 'Bay School')).response.status,
          404,
        );
      }
      await signIn('staff-a');
      const left = await exit('transferred', 'Bay School');
      assert.equal(left.response.status, 200, JSON.stringify(left.error));
      assert.equal(left.data?.classesEnded, 1);
      assert.deepEqual(
        (await exit('transferred', 'Bay School')).data,
        left.data,
      );
      const readExit = () =>
        client.GET('/api/v1/enrollments/{enrollmentId}/exit', {
          params: { path: { enrollmentId } },
        });
      assert.equal((await readExit()).data?.reason, 'The family is moving.');
      as(family);
      assert.equal((await readExit()).response.status, 404);
      await signIn('staff-a');
      assert.equal(
        (await exit('withdrawn', null, 'another-exit')).response.status,
        409,
      );
      assert.equal(
        read(`SELECT e.state||':'||ce.state||':'||w.state||':'||r.state
             FROM enrollments e JOIN class_enrollments ce ON ce.enrollment_id=e.id,
                  waitlist_entries w JOIN seat_reservations r ON r.waitlist_id=w.id
            WHERE e.id='${enrollmentId}'`),
        'transferred:withdrawn:offered:held',
      );

      for (const table of [
        'application_details',
        'application_documents',
        'enrollment_exits',
      ])
        assert.throws(() =>
          read(
            `BEGIN; SET LOCAL ROLE becomuna_app; SELECT count(*) FROM ${table}; COMMIT;`,
          ),
        );
    } finally {
      await api.close();
    }
  },
);
