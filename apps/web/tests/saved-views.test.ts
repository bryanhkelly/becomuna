import assert from 'node:assert/strict';
import test from 'node:test';
import {
  currentFilters,
  sameFilters,
  withFilters,
} from '../src/lib/saved-view-filters.js';
import { shortcutGroups } from '../src/lib/navigation-matches.js';
import { recordShortcut } from '../src/lib/record-shortcut.js';

void test('a view keeps the filters, not search words or the open record', () => {
  const params = new URLSearchParams(
    'view=organization%3A1&roleCode=teacher&name=Ada&person=2&cursor=next&state=',
  );
  assert.deepEqual(currentFilters('people', params), { roleCode: 'teacher' });
});

void test('opening a view replaces every filter and keeps the rest of the address', () => {
  const params = new URLSearchParams(
    'view=organization%3A1&roleCode=teacher&name=Ada&person=2&cursor=next',
  );
  assert.equal(
    withFilters('people', params, { state: 'active', name: 'Bea' }).toString(),
    'view=organization%3A1&state=active',
  );
  assert.equal(
    withFilters('people', params, {}).toString(),
    'view=organization%3A1',
  );
});

void test('filters are the same whatever their order', () => {
  assert.ok(sameFilters({ a: '1', b: '2' }, { b: '2', a: '1' }));
  assert.ok(!sameFilters({ a: '1' }, { a: '1', b: '2' }));
  assert.ok(!sameFilters({ a: '1' }, { a: '2' }));
});

void test('search offers favorites first and names each record once', () => {
  const named = (kind: 'class' | 'person', id: string, title: string) =>
    recordShortcut({
      kind,
      id,
      title,
      organizationId: 'org',
      detail: null,
      favorite: false,
    });
  const shortcuts = {
    favorites: [named('class', '1', 'Digital Skills')],
    recent: [
      named('class', '1', 'Digital Skills'),
      named('person', '2', 'Ada Lovelace'),
    ],
  };
  assert.deepEqual(
    shortcutGroups(shortcuts, '').map(({ label, items }) => [
      label,
      items.map((item) => item.id),
    ]),
    [
      ['Favorites', ['/classes/1']],
      ['Recently opened', ['/organizations/org/people/2']],
    ],
  );
  assert.deepEqual(
    shortcutGroups(shortcuts, 'ada').map((group) => group.id),
    ['recent'],
  );
});
