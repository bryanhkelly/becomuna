import assert from 'node:assert/strict';
import test from 'node:test';
import { uploadDocument } from '../src/lib/document-upload.js';

type Call = { path: string; init: Record<string, unknown> };
type Transfer = Parameters<typeof uploadDocument>[2]['transfer'];

function fakeClient(beginState: string) {
  const calls: Call[] = [];
  const ok = (data: unknown) => ({
    data,
    error: undefined,
    response: new Response(null, { status: 200 }),
  });
  const client = {
    POST(path: string, init: Record<string, unknown>) {
      calls.push({ path, init });
      if (path === '/api/v1/files/uploads/batch') {
        return Promise.resolve(
          ok({
            items: [
              {
                uploadId: 'upload-1',
                state: beginState,
                upload:
                  beginState === 'pending'
                    ? {
                        url: 'https://storage.example.test/object',
                        headers: { 'Content-Type': 'application/pdf' },
                      }
                    : null,
              },
            ],
          }),
        );
      }
      if (path.endsWith('/complete'))
        return Promise.resolve(ok({ uploadId: 'upload-1', state: 'verified' }));
      if (path.endsWith('/activate'))
        return Promise.resolve(ok({ assetId: 'upload-1' }));
      throw new Error(`Unexpected ${path}`);
    },
  };
  return {
    calls,
    client: client as unknown as Parameters<typeof uploadDocument>[0],
  };
}

/** A storage transfer that records each PUT and answers with `status`. */
async function withFetch<T>(
  status: number,
  run: (puts: string[], transfer: Transfer) => Promise<T>,
): Promise<T> {
  const puts: string[] = [];
  const transfer: Transfer = (target) => {
    puts.push(`PUT ${target.url}`);
    return status >= 200 && status < 300
      ? Promise.resolve()
      : Promise.reject(
          new Error('The file upload was not accepted. Retry the same file.'),
        );
  };
  return run(puts, transfer);
}

const file = new File([new Uint8Array([1, 2, 3])], 'essay.pdf', {
  type: 'application/pdf',
});

void test('a scanned upload is bound to its purpose, transferred, verified and activated', async () => {
  const { client, calls } = fakeClient('pending');
  const result = await withFetch(200, async (puts, transfer) => {
    const uploaded = await uploadDocument(
      client,
      {},
      {
        operationId: 'operation-1',
        file,
        idempotencyKey: 'submission-key-1',
        purpose: { recipientId: 'recipient-1' },
        scans: true,
        transfer,
      },
    );
    assert.deepEqual(puts, ['PUT https://storage.example.test/object']);
    return uploaded;
  });
  assert.deepEqual(result, { uploadId: 'upload-1', assetId: 'upload-1' });
  assert.deepEqual(
    calls.map((call) => call.path),
    [
      '/api/v1/files/uploads/batch',
      '/api/v1/operations/{operationId}/files/uploads/{uploadId}/complete',
      '/api/v1/operations/{operationId}/files/uploads/{uploadId}/activate',
    ],
  );
  const declared = (
    calls[0]?.init['body'] as { files: Record<string, unknown>[] }
  ).files[0];
  assert.equal(declared?.['recipientId'], 'recipient-1');
  assert.equal(declared?.['assignmentRevisionId'], undefined);
  assert.equal(declared?.['fileName'], file.name);
  assert.equal(declared?.['size'], 3);
  assert.equal(
    declared?.['sha256'],
    '039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81',
  );
});

void test('an unscanned upload stops after verification', async () => {
  const { client, calls } = fakeClient('pending');
  const result = await withFetch(200, (_puts, transfer) =>
    uploadDocument(
      client,
      {},
      {
        operationId: 'operation-1',
        file,
        idempotencyKey: 'document-key-1',
        purpose: {},
        scans: false,
        transfer,
      },
    ),
  );
  assert.deepEqual(result, { uploadId: 'upload-1' });
  assert.ok(!calls.some((call) => call.path.endsWith('/activate')));
});

void test('a replayed verified upload is not transferred again but is still activated', async () => {
  const { client, calls } = fakeClient('verified');
  await withFetch(200, async (puts, transfer) => {
    await uploadDocument(
      client,
      {},
      {
        operationId: 'operation-1',
        file,
        idempotencyKey: 'submission-key-1',
        purpose: { recipientId: 'recipient-1' },
        scans: true,
        transfer,
      },
    );
    assert.deepEqual(puts, []);
  });
  assert.ok(calls.some((call) => call.path.endsWith('/activate')));
});

void test('a refused transfer is reported and never verified', async () => {
  const { client, calls } = fakeClient('pending');
  await withFetch(403, (_puts, transfer) =>
    assert.rejects(
      uploadDocument(
        client,
        {},
        {
          operationId: 'operation-1',
          file,
          idempotencyKey: 'submission-key-1',
          purpose: { recipientId: 'recipient-1' },
          scans: true,
          transfer,
        },
      ),
      /not accepted/,
    ),
  );
  assert.equal(calls.length, 1);
});

void test('cancellation during transfer does not finalize or activate the upload', async () => {
  const { client, calls } = fakeClient('pending');
  const controller = new AbortController();
  await assert.rejects(
    uploadDocument(
      client,
      {},
      {
        operationId: 'op-1',
        file,
        idempotencyKey: 'upload-intent',
        purpose: {},
        scans: true,
        signal: controller.signal,
        transfer: (_target, _file, signal) => {
          assert.equal(signal, controller.signal);
          controller.abort();
          return Promise.resolve();
        },
      },
    ),
    { name: 'AbortError' },
  );
  assert.equal(calls.length, 1);
});
