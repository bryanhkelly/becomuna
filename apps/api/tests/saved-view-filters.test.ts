import assert from 'node:assert/strict';
import test from 'node:test';
import {
  savableFilters,
  savedViewLists,
} from '../src/modules/people/shortcut-filters.js';

const id = 'c2800000-0000-4000-8000-000000000001';

void test('a list saves only its own choices and record ids', () => {
  assert.ok(savableFilters('people', { roleCode: 'room_facilitator' }));
  assert.ok(savableFilters('people', { siteId: id, favorites: '1' }));
  assert.ok(savableFilters('classes', { view: 'state:active' }));
  assert.ok(savableFilters('classes', { view: `deployment:${id}` }));
  assert.ok(savableFilters('enrollments', { queue: 'waitlist', classId: id }));
  assert.ok(!savableFilters('documents', { roleCode: 'teacher' }));
  assert.ok(!savableFilters('classes', { view: 'all of them' }));
  assert.ok(!savableFilters('people', { siteId: 'north' }));
});

void test('typed words, open records and empty views are never saved', () => {
  for (const list of savedViewLists) {
    assert.ok(!savableFilters(list, {}));
    for (const name of ['name', 'q', 'person', 'application', 'cursor', 'date'])
      assert.ok(!savableFilters(list, { [name]: 'ada' }), `${list} ${name}`);
    assert.ok(!savableFilters(list, { constructor: 'ada' }));
  }
});
