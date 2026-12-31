import assert from 'node:assert/strict';
import test from 'node:test';
import { createBecomunaClient } from '@becomuna/sdk';
import {
  messageFileError,
  sendMessageFiles,
  shortFileName,
} from '../src/lib/message-files.js';

const pdf = (name: string) =>
  new File(['%PDF-1.4'], name, { type: 'application/pdf' });

void test('only files the conversation takes are chosen', () => {
  assert.equal(messageFileError(pdf('a.pdf')), undefined);
  for (const file of [
    new File([], 'empty.pdf', { type: 'application/pdf' }),
    new File(['x'], 'page.html', { type: 'text/html' }),
  ])
    assert.match(messageFileError(file) ?? '', /up to 25 MB/);
  assert.equal(shortFileName('room list.pdf'), 'room list.pdf');
  assert.equal(
    shortFileName(`${'long '.repeat(20)}list 2027.pdf`),
    'long long long long …t 2027.pdf',
  );
});

void test('files are uploaded and checked in order, and a second try reuses their keys', async () => {
  const calls: string[] = [];
  const keys: string[] = [];
  let refuse = true;
  const client = createBecomunaClient({
    baseUrl: 'https://api.example',
    fetch: async (input, init) => {
      const request = new Request(input, init);
      const { pathname } = new URL(request.url);
      calls.push(pathname.replace('/api/v1/me/communication-threads/t', ''));
      if (pathname.endsWith('/uploads')) {
        const body = (await request.json()) as {
          idempotencyKey: string;
          fileName: string;
        };
        keys.push(body.idempotencyKey);
        return Response.json({
          uploadId: body.fileName,
          state: 'pending',
          upload: { url: 'https://store', headers: {}, expiresInSeconds: 60 },
        });
      }
      const fileId = pathname.split('/').at(-2);
      if (fileId === 'b.pdf' && refuse)
        return Response.json(
          { code: 'invalid_state', message: 'Not safe.', correlationId: 'c' },
          { status: 422 },
        );
      return Response.json({ fileId, name: fileId });
    },
  });
  const files = [
    { key: 'key-aaaa', file: pdf('a.pdf') },
    { key: 'key-bbbb', file: pdf('b.pdf') },
  ];
  let stored = 0;
  const send = () =>
    sendMessageFiles(files, { client, headers: {}, threadId: 't' }, () => {
      stored += 1;
      return Promise.resolve();
    });
  await assert.rejects(send());
  refuse = false;
  assert.deepEqual(await send(), ['a.pdf', 'b.pdf']);
  assert.deepEqual(keys, ['key-aaaa', 'key-bbbb', 'key-aaaa', 'key-bbbb']);
  assert.deepEqual(calls.slice(0, 4), [
    '/files/uploads',
    '/files/a.pdf/finish',
    '/files/uploads',
    '/files/b.pdf/finish',
  ]);
  assert.equal(stored, 4);
});
