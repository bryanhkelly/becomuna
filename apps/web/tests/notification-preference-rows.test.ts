import assert from 'node:assert/strict';
import test from 'node:test';
import { notificationPreferenceRows } from '../src/lib/notification-preference-rows.js';

void test('rows follow the message classes with their email defaults', () => {
  const { items, purposeOf } = notificationPreferenceRows(new Map());
  assert.deepEqual(
    items.map((item) => [item.label, item.enabled]),
    [
      ['Security and account', ['in_app', 'email', 'push']],
      ['Emergencies', ['in_app', 'email', 'push']],
      ['Needs your attention', ['in_app', 'email', 'push']],
      ['Learning updates', ['in_app', 'push']],
      ['Messages', ['in_app', 'push']],
      ['Receipts, confirmations and records', ['in_app', 'email']],
      ['Show message previews', []],
      ['News and offers', []],
    ],
  );
  const records = items.find((item) => item.id === 'transactional');
  assert.ok(records?.channels.every((channel) => channel.mandatory));
  // Receipts and records are never pushed.
  assert.ok(records?.channels.every((channel) => channel.id !== 'push'));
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
  assert.deepEqual(enabled('action_required'), ['in_app', 'push']);
  assert.deepEqual(enabled('activity:Learning'), ['in_app', 'email', 'push']);
});

void test('previews are off on each channel until turned on there', () => {
  const { items, purposeOf } = notificationPreferenceRows(
    new Map(),
    new Map([['previews', { id: 'p', on: true }]]),
  );
  const row = items.find((item) => item.id === 'previews');
  assert.deepEqual(row?.enabled, ['push']);
  assert.equal(purposeOf.get('previews'), 'previews');
});

void test('a saved push choice turns push off for its row only', () => {
  const { items } = notificationPreferenceRows(
    new Map(),
    new Map([['communications', { id: 'c', on: false }]]),
  );
  const enabled = (id: string) => items.find((item) => item.id === id)?.enabled;
  assert.deepEqual(enabled('activity:Communications'), ['in_app']);
  assert.deepEqual(enabled('activity:Learning'), ['in_app', 'push']);
});
