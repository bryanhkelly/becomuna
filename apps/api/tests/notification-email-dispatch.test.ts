import assert from 'node:assert/strict';
import test from 'node:test';
import {
  apiOriginSetting,
  combinedReceiptRepository,
  notificationEmailSettings,
  notificationEmailText,
  notificationPreferencesUrl,
  webOriginSetting,
} from '../src/modules/communications/notification-dispatch-repository.js';
import {
  campaignEmailText,
  campaignUnsubscribeHeaders,
  campaignUnsubscribeUrl,
} from '../src/modules/communications/dispatch-repository.js';
import type { EmailDeliveryEvent } from '../src/modules/communications/email-provider.js';

void test('notification email is off unless sender and origin are both set', () => {
  assert.equal(notificationEmailSettings({}), undefined);
  assert.deepEqual(
    notificationEmailSettings({
      COMMUNICATIONS_NOTIFICATION_SENDER: 'Becomuna <notify@example.test>',
      BECOMUNA_WEB_ORIGIN: 'https://app.example.test',
    }),
    {
      sender: 'Becomuna <notify@example.test>',
      origin: 'https://app.example.test',
    },
  );
  for (const environment of [
    { COMMUNICATIONS_NOTIFICATION_SENDER: 'notify@example.test' },
    { BECOMUNA_WEB_ORIGIN: 'https://app.example.test' },
    {
      COMMUNICATIONS_NOTIFICATION_SENDER: 'not an address',
      BECOMUNA_WEB_ORIGIN: 'https://app.example.test',
    },
    {
      COMMUNICATIONS_NOTIFICATION_SENDER: 'notify@example.test',
      BECOMUNA_WEB_ORIGIN: 'http://app.example.test',
    },
    {
      COMMUNICATIONS_NOTIFICATION_SENDER: 'notify@example.test',
      BECOMUNA_WEB_ORIGIN: 'https://app.example.test/path',
    },
    {
      COMMUNICATIONS_NOTIFICATION_SENDER: 'notify@example.test',
      BECOMUNA_WEB_ORIGIN: 'https://user:pass@app.example.test',
    },
  ]) {
    assert.throws(() => notificationEmailSettings(environment));
  }
});

void test('notification email text holds only the title and fixed links', () => {
  const text = notificationEmailText(
    'Grade released',
    'Learning updates',
    'https://app.example.test',
  );
  assert.equal(
    text,
    [
      'Grade released',
      '',
      'Sign in to Becomuna to see the details: https://app.example.test/notifications',
      '',
      'You receive this email because Learning updates email is on in your notification preferences. Change it at https://app.example.test/me/settings/notifications',
    ].join('\n'),
  );
});

void test('an email that cannot be turned off says why it was sent', () => {
  const text = notificationEmailText(
    'Purchase complete',
    null,
    'https://app.example.test',
  );
  assert.match(
    text,
    /because it is about your account, a transaction or an official record\. It cannot be turned off\./,
  );
  assert.doesNotMatch(text, /email is on/);
});

void test('receipts try each delivery table until one matches', async () => {
  const event: EmailDeliveryEvent = {
    provider: 'resend',
    eventId: 'evt_1',
    reference: 'ref_1',
    deliveryId: '550e8400-e29b-41d4-a716-446655440000',
    occurredAt: '2026-12-17T12:00:00Z',
    state: 'delivered',
  };
  const calls: string[] = [];
  const repository = (name: string, matches: boolean) => ({
    recordReceipt() {
      calls.push(name);
      return Promise.resolve(matches);
    },
  });
  assert.equal(
    await combinedReceiptRepository(
      repository('campaign', false),
      repository('notification', true),
    ).recordReceipt(event),
    true,
  );
  assert.deepEqual(calls, ['campaign', 'notification']);
  calls.length = 0;
  assert.equal(
    await combinedReceiptRepository(
      repository('campaign', true),
      repository('notification', true),
    ).recordReceipt(event),
    true,
  );
  assert.deepEqual(calls, ['campaign']);
  assert.equal(
    await combinedReceiptRepository(
      repository('campaign', false),
      repository('notification', false),
    ).recordReceipt(event),
    false,
  );
});

void test('campaign email ends with a stable unsubscribe link', () => {
  const token = '22222222-2222-4222-8222-222222222222';
  const text = campaignEmailText(
    'Spring open house.\n\n',
    'https://app.example.test',
    token,
  );
  assert.equal(
    text,
    [
      'Spring open house.',
      '',
      '--',
      `Unsubscribe from these emails: https://app.example.test/unsubscribe/${token}`,
    ].join('\n'),
  );
  assert.equal(
    campaignUnsubscribeUrl('https://app.example.test', token),
    `https://app.example.test/unsubscribe/${token}`,
  );
});

void test('the web origin must be a bare https origin', () => {
  assert.equal(webOriginSetting({}), undefined);
  assert.equal(
    webOriginSetting({ BECOMUNA_WEB_ORIGIN: 'https://app.example.test/' }),
    'https://app.example.test',
  );
  for (const origin of [
    'http://app.example.test',
    'https://app.example.test/path',
    'https://user:pass@app.example.test',
    'not a url',
  ]) {
    assert.throws(() => webOriginSetting({ BECOMUNA_WEB_ORIGIN: origin }));
  }
});

void test('campaign email offers one-click unsubscribe only through the API', () => {
  const token = '7d0c1b3e-0000-4000-8000-000000000001';
  assert.deepEqual(
    campaignUnsubscribeHeaders('https://app.example.test', token),
    {
      'List-Unsubscribe': `<https://app.example.test/unsubscribe/${token}>`,
    },
  );
  assert.deepEqual(
    campaignUnsubscribeHeaders(
      'https://app.example.test',
      token,
      'https://api.example.test',
    ),
    {
      'List-Unsubscribe': `<https://api.example.test/api/v1/public/campaign-unsubscribes/${token}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  );
});

void test('optional notification email unsubscribes at the preferences page', () => {
  assert.equal(
    notificationPreferencesUrl('https://app.example.test'),
    'https://app.example.test/me/settings/notifications',
  );
});

void test('the API origin is optional and must be a bare https origin', () => {
  assert.equal(apiOriginSetting({}), undefined);
  assert.equal(
    apiOriginSetting({ BECOMUNA_API_ORIGIN: 'https://api.example.test/' }),
    'https://api.example.test',
  );
  for (const origin of [
    'http://api.example.test',
    'https://api.example.test/v1',
    'https://user:secret@api.example.test',
    'not a url',
  ]) {
    assert.throws(() => apiOriginSetting({ BECOMUNA_API_ORIGIN: origin }));
  }
});
