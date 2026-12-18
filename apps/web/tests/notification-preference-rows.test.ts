import assert from 'node:assert/strict';
import test from 'node:test';
import { notificationPreferenceRows } from '../src/lib/notification-preference-rows.js';

void test('rows follow the message classes with their email defaults', () => {
  const { items, purposeOf } = notificationPreferenceRows(new Map());
  assert.deepEqual(
    items.map((item) => [item.label, item.enabled]),
    [
      ['Security and account', ['in_app', 'email']],
      ['Emergencies', ['in_app', 'email']],
      ['Needs your attention', ['in_app', 'email']],
      ['Learning updates', ['in_app']],
      ['Messages', ['in_app']],
      ['Receipts, confirmations and records', ['in_app', 'email']],
      ['News and offers', []],
    ],
  );
  const records = items.find((item) => item.id === 'transactional');
  assert.ok(records?.channels.every((channel) => channel.mandatory));
  assert.equal(purposeOf.has('transactional'), false);
  // Sign-in alerts are always emailed; there is no choice to turn off.
  const security = items.find((item) => item.id === 'security');
  assert.ok(security?.channels.every((channel) => channel.mandatory));
  assert.equal(purposeOf.has('security'), false);
  // Urgent organization alerts are always emailed too.
  const emergency = items.find((item) => item.id === 'emergency');
  assert.ok(emergency?.channels.every((channel) => channel.mandatory));
  assert.equal(purposeOf.has('emergency'), false);
  assert.equal(purposeOf.get('action_required'), 'alerts');
  assert.equal(purposeOf.get('activity:Learning'), 'learning');
  assert.equal(purposeOf.get('activity:Communications'), 'communications');
});

void test('a saved choice overrides the class default', () => {
  const { items } = notificationPreferenceRows(
    new Map([
      ['alerts', { id: 'a', on: false }],
      ['learning', { id: 'b', on: true }],
    ]),
  );
  const enabled = (id: string) => items.find((item) => item.id === id)?.enabled;
  assert.deepEqual(enabled('action_required'), ['in_app']);
  assert.deepEqual(enabled('activity:Learning'), ['in_app', 'email']);
});
