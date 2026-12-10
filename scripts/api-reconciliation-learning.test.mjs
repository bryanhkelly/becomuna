// Transient Stage 0 characterization of the actual SDK algorithms.
// Synthetic client injection; this is not HTTP or PostgreSQL acceptance.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';

const source = readFileSync(new URL('../packages/sdk/src/index.ts', import.meta.url), 'utf8');
const start = source.indexOf('export async function iterateCollection');
const end = source.indexOf('export type PersonalCalendarSource', start);
assert.ok(start >= 0 && end > start, 'SDK extraction anchors changed');
const actual = source.slice(start, end);
// Only the client factory is replaced. The collection and learning logic is unmodified.
const moduleSource = stripTypeScriptTypes(`function createBecomunaClient(options) { return options.syntheticClient(options); }\n${actual}`);
const { loadMyLearning } = await import('data:text/javascript;base64,' + Buffer.from(moduleSource).toString('base64'));
const workspace = { organizationId: 'org', operationId: 'operation' };
const activity = (activityId, unitId, lessonPosition, activityPosition, completedAt = null) => ({ activityId, unitId, lessonPosition, activityPosition, completedAt });
const page = (items, nextCursor = null) => ({ data: { items, nextCursor } });
const progress = { completedActivityCount: 1 };
function fixture(activityPages, { deniedProgress = false, tokenChange = false } = {}) {
  let credential = 'actor-a';
  const calls = [];
  let index = 0;
  const options = {
    accessToken: () => credential,
    syntheticClient: (bound) => ({ GET: async (path, { params }) => {
      assert.equal(bound.accessToken(), 'actor-a');
      assert.deepEqual(params.header, { 'x-becomuna-organization': 'org', 'x-becomuna-operation': 'operation' });
      calls.push({ path, cursor: params.query?.cursor ?? null });
      if (path.endsWith('/learning-classes')) return page([{ id: 'class' }]);
      if (path.endsWith('/learning-progress')) return deniedProgress ? {} : { data: progress };
      if (tokenChange) credential = 'actor-b';
      assert.ok(path.endsWith('/curriculum/activities'));
      return activityPages[Math.min(index++, activityPages.length - 1)];
    } }),
  };
  return { options, calls };
}

test('single-unit resume uses lesson and activity positions across pages', async () => {
  const f = fixture([page([activity('late', 'u1', 2, 1), activity('done', 'u1', 1, 1, '2026-12-01T00:00:00Z')], 'next'), page([activity('next', 'u1', 1, 2)])]);
  const result = await loadMyLearning(f.options, workspace);
  assert.equal(result.complete, true);
  assert.equal(result.items[0].resumeActivity.activityId, 'next');
  assert.deepEqual(result.items[0].recentCompletions.map(x => x.activityId), ['done']);
  assert.deepEqual(f.calls.filter(x => x.path.endsWith('/activities')).map(x => x.cursor), [null, 'next']);
});

test('multi-unit curriculum deliberately withholds resume even when all pages are complete', async () => {
  const f = fixture([page([activity('first', 'u1', 1, 1), activity('second', 'u2', 1, 1)])]);
  const result = await loadMyLearning(f.options, workspace);
  assert.equal(result.complete, true);
  assert.equal(result.items[0].activitiesComplete, true);
  assert.equal(result.items[0].resumeActivity, null);
});

test('incomplete activity collection never asserts a resume destination', async () => {
  const f = fixture([page([activity('first', 'u1', 1, 1)], 'repeat')]);
  const result = await loadMyLearning(f.options, workspace);
  assert.equal(result.complete, false);
  assert.equal(result.items[0].activitiesComplete, false);
  assert.equal(result.items[0].resumeActivity, null);
  assert.equal(f.calls.filter(x => x.path.endsWith('/activities')).length, 20);
});

test('unavailable progress is not interpreted as zero or completion', async () => {
  const f = fixture([], { deniedProgress: true });
  const result = await loadMyLearning(f.options, workspace);
  assert.equal(result.complete, false);
  assert.equal(result.items[0].progress, null);
  assert.equal(result.items[0].resumeActivity, null);
  assert.equal(f.calls.length, 2);
});

test('activity denial fails the entire collection instead of returning stale resume', async () => {
  const f = fixture([page([activity('first', 'u1', 1, 1)], 'next'), {}]);
  await assert.rejects(loadMyLearning(f.options, workspace), /Learning activities unavailable/);
});

test('credential change rejects the result and all in-flight requests use the original credential', async () => {
  const f = fixture([page([activity('first', 'u1', 1, 1)])], { tokenChange: true });
  await assert.rejects(loadMyLearning(f.options, workspace), /Learning workspace changed/);
});
