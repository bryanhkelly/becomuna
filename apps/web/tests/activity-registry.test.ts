import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  isRegisteredPersonalAction,
  personalActivityActions,
  personalActivityPageLabels,
  retiredActivityPages,
} from '../src/lib/activity-registry.js';
import { activityRoutePolicies } from '../src/lib/activity-route-policy.js';
import { deviceMarker } from '../src/lib/device-marker.js';
import { activityExportFilename } from '../src/lib/activity-export.js';

const root = (relative: string) =>
  fileURLToPath(new URL(relative, import.meta.url));

function registryRows(): string[] {
  const directory = fileURLToPath(
    new URL('../../../packages/database/schema/forward/', import.meta.url),
  );
  const rows = new Set<string>();
  for (const name of readdirSync(directory)
    .filter((file) => file.endsWith('.sql'))
    .sort()) {
    const source = readFileSync(join(directory, name), 'utf8');
    // Forwards apply in order: seeds register identifiers and retirements
    // remove them.
    for (const statement of source.matchAll(
      /(INSERT INTO|DELETE FROM) public\.product_activity_identifiers([^;]*);/g,
    )) {
      for (const match of statement[2]!.matchAll(
        /\('(page|action)', '([^']+)', '([^']+)'\)/g,
      )) {
        const row = `${match[1]} ${match[2]} ${match[3]}`;
        if (statement[1] === 'INSERT INTO') rows.add(row);
        else rows.delete(row);
      }
    }
  }
  return [...rows];
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

void test('the web registry equals the database identifier registry', () => {
  const web = Object.entries(personalActivityActions).flatMap(
    ([pageId, actions]) => [
      `page ${pageId} ${pageId}`,
      ...Object.keys(actions).map((actionId) => `action ${pageId} ${actionId}`),
    ],
  );
  assert.deepEqual(web.sort(), registryRows().sort());
});

void test('every personal and workspace route page is registered and labelled', () => {
  const personal = new Set(
    Object.values(activityRoutePolicies)
      .filter(
        (route) => route.policy === 'personal' || route.policy === 'workspace',
      )
      .map((route) => route.pageId),
  );
  assert.deepEqual(
    [...personal, ...retiredActivityPages].sort(),
    Object.keys(personalActivityActions).sort(),
  );
  for (const page of personal) {
    assert.ok(personalActivityPageLabels[page], page);
  }
});

void test('every tagged control is registered and every action is tagged', () => {
  const tagged = new Map<string, string[]>();
  for (const file of sourceFiles(root('../src'))) {
    for (const match of readFileSync(file, 'utf8').matchAll(
      /data-activity-action="([^"]+)"/g,
    )) {
      tagged.set(match[1]!, [...(tagged.get(match[1]!) ?? []), file]);
    }
  }
  // Brentwood's PersonalActivityPage tags its own history and session controls
  // through `actionId`; the paging ids are built from the `me.activity` prefix.
  const brentwoodPage = readFileSync(
    root(
      '../../../node_modules/@becomuna/brentwood/dist/components/workspace/shared-reference-pages.js',
    ),
    'utf8',
  );
  for (const [actionId, literal] of [
    ['me.activity.previous', '"me.activity"'],
    ['me.activity.next', '"me.activity"'],
    ['me.activity.refresh', '"me.activity.refresh"'],
    ['me.activity.export', '"me.activity.export"'],
    ['me.activity.clear', '"me.activity.clear"'],
  ] as const) {
    assert.ok(brentwoodPage.includes(literal), actionId);
    tagged.set(actionId, [...(tagged.get(actionId) ?? []), 'Brentwood']);
  }
  const registered = Object.values(personalActivityActions).flatMap((actions) =>
    Object.keys(actions),
  );
  assert.deepEqual([...tagged.keys()].sort(), registered.sort());
  for (const [pageId, actions] of Object.entries(personalActivityActions)) {
    for (const actionId of Object.keys(actions)) {
      assert.ok(isRegisteredPersonalAction(pageId, actionId), actionId);
      assert.equal(isRegisteredPersonalAction('me.events', actionId), false);
    }
  }
});

void test('the device marker is stable, opaque and survives blocked storage', () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  } as Storage;
  const first = deviceMarker(storage);
  assert.match(first ?? '', /^[A-Za-z0-9_-]{22,128}$/);
  assert.equal(deviceMarker(storage), first);
  const blocked = {
    getItem: () => {
      throw new Error('blocked');
    },
  } as unknown as Storage;
  assert.equal(deviceMarker(blocked), undefined);
});

void test('activity exports are named by their export date', () => {
  assert.equal(
    activityExportFilename('2026-12-17T22:00:00.000Z'),
    'my-activity-2026-12-17.json',
  );
});
