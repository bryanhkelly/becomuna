import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadEmailProvider } from '../src/modules/communications/configuration.js';
import type {
  EmailMessage,
  EmailProvider,
} from '../src/modules/communications/email-provider.js';
import { createResendProvider } from '../src/modules/communications/resend.js';

const message: EmailMessage = {
  from: 'Learning <hello@example.test>',
  to: 'learner@example.test',
  subject: 'Welcome',
  text: 'Your class is ready.',
  html: '<p>Your class is ready.</p>',
  deliveryId: '11111111-1111-4111-8111-111111111111',
  idempotencyKey: 'delivery/example-01',
};

void describe('Email provider transport', () => {
  void it('loads only supported and complete configuration', () => {
    assert.equal(loadEmailProvider({}), undefined);
    assert.throws(() => loadEmailProvider({ EMAIL_PROVIDER: 'resend' }));
    assert.throws(() =>
      loadEmailProvider({ EMAIL_PROVIDER: 'unknown', RESEND_API_KEY: 'test' }),
    );
    assert.equal(loadEmailProvider({ RESEND_API_KEY: 'test' })?.name, 'resend');
  });

  void it('sends small files as base64 and refuses unsafe file names', async () => {
    let body = '';
    let calls = 0;
    const provider = createResendProvider('test', (_input, init) => {
      calls += 1;
      body = typeof init?.body === 'string' ? init.body : '';
      return Promise.resolve(Response.json({ id: 'provider-124' }));
    });
    const file = {
      filename: 'invitation.ics',
      contentType: 'text/calendar; charset=utf-8',
      content: 'BEGIN:VCALENDAR é',
    };
    await provider.send({ ...message, attachments: [file] });
    assert.deepEqual(
      (JSON.parse(body) as { attachments: unknown }).attachments,
      [
        {
          filename: 'invitation.ics',
          content_type: 'text/calendar; charset=utf-8',
          content: Buffer.from(file.content).toString('base64'),
        },
      ],
    );
    await assert.rejects(
      provider.send({
        ...message,
        attachments: [{ ...file, filename: '../a\r\nb.ics' }],
      }),
    );
    assert.equal(calls, 1);
  });

  void it('submits a stable message and returns acceptance, not delivery', async () => {
    const calls: RequestInit[] = [];
    const request: typeof fetch = (input, init) => {
      assert.equal(input, 'https://api.resend.com/emails');
      assert.ok(init);
      calls.push(init);
      return Promise.resolve(Response.json({ id: 'provider-123' }));
    };
    const provider = createResendProvider('test', request);
    assert.deepEqual(await provider.send(message), {
      state: 'accepted',
      provider: 'resend',
      reference: 'provider-123',
    });
    assert.equal(calls.length, 1);
    const call = calls[0];
    assert.ok(call);
    assert.equal(call.method, 'POST');
    assert.equal(call.redirect, 'error');
    assert.equal(
      new Headers(call.headers).get('Idempotency-Key'),
      message.idempotencyKey,
    );
    assert.equal(new Headers(call.headers).get('Authorization'), 'Bearer test');
    assert.equal(
      call.body,
      JSON.stringify({
        from: message.from,
        to: [message.to],
        subject: message.subject,
        text: message.text,
        tags: [{ name: 'becomuna_delivery_id', value: message.deliveryId }],
        html: message.html,
      }),
    );
  });

  void it('passes list headers and refuses header injection', async () => {
    const bodies: string[] = [];
    const provider = createResendProvider('test', (_input, init) => {
      bodies.push(typeof init?.body === 'string' ? init.body : '');
      return Promise.resolve(Response.json({ id: 'provider-124' }));
    });
    const headers = {
      'List-Unsubscribe': '<https://app.example.test/unsubscribe/token>',
    };
    await provider.send({ ...message, headers });
    assert.deepEqual(
      (JSON.parse(bodies[0] ?? '{}') as { headers?: unknown }).headers,
      headers,
    );
    await assert.rejects(
      provider.send({
        ...message,
        headers: { 'List-Unsubscribe': '<https://x.test>\r\nBcc: a@b.test' },
      }),
    );
    await assert.rejects(
      provider.send({ ...message, headers: { 'Bad Header': 'value' } }),
    );
    assert.equal(bodies.length, 1);
  });

  void it('normalizes failures without retrying or leaking content', async () => {
    for (const [status, state, retryable, stopBatch] of [
      [400, 'rejected', false, false],
      [429, 'rejected', true, true],
      [409, 'unconfirmed', true, false],
      [500, 'unconfirmed', true, true],
    ] as const) {
      let calls = 0;
      const provider = createResendProvider('test', () => {
        calls += 1;
        return Promise.resolve(new Response('private payload', { status }));
      });
      assert.deepEqual(await provider.send(message), {
        state,
        provider: 'resend',
        retryable,
        stopBatch,
      });
      assert.equal(calls, 1);
    }
  });

  void it('treats missing receipts and network errors as uncertain', async () => {
    for (const request of [
      () => Promise.resolve(Response.json({})),
      () => Promise.resolve(new Response('not JSON')),
      () => Promise.reject(new Error('private network error')),
    ]) {
      assert.deepEqual(
        await createResendProvider('test', request).send(message),
        {
          state: 'unconfirmed',
          provider: 'resend',
          retryable: true,
          stopBatch: true,
        },
      );
    }
  });

  void it('rejects invalid submissions before contacting the provider', async () => {
    let calls = 0;
    const provider = createResendProvider('test', () => {
      calls += 1;
      return Promise.reject(new Error('Unexpected provider call'));
    });
    await assert.rejects(
      provider.send({ ...message, idempotencyKey: '' }),
      /Email submission is invalid/,
    );
    await assert.rejects(
      provider.send({ ...message, from: 'sender\r\nother' }),
      /Email submission is invalid/,
    );
    await assert.rejects(
      provider.send({ ...message, to: 'learner@school.demo' }),
      /Email submission is invalid/,
    );
    await assert.rejects(
      provider.send({ ...message, to: 'Learner <learner@school.demo>' }),
      /Email submission is invalid/,
    );
    await assert.rejects(
      provider.send({ ...message, deliveryId: 'not-a-uuid' }),
      /Email submission is invalid/,
    );
    assert.equal(calls, 0);
  });

  void it('allows a different transport behind the same contract', async () => {
    const alternate: EmailProvider = {
      name: 'alternate',
      send: (input) =>
        Promise.resolve({
          state: 'accepted',
          provider: 'alternate',
          reference: input.idempotencyKey,
        }),
    };
    assert.deepEqual(await alternate.send(message), {
      state: 'accepted',
      provider: 'alternate',
      reference: message.idempotencyKey,
    });
  });
});
