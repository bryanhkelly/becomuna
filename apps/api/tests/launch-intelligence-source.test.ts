import assert from 'node:assert/strict';
import test from 'node:test';
import { sha256 } from '../src/foundation/semantic-identity.js';
import { projectLaunchSource } from '../src/modules/launch/intelligence-source.js';
import type {
  InputRow,
  WorkstreamRow,
} from '../src/modules/launch/workspace-repository.js';
import type { StreamTarget } from '../src/modules/launch/workspace-service.js';

const scope: StreamTarget = {
  organizationId: 'org',
  operationId: 'operation',
  siteId: 'site',
  launchId: 'launch',
  workstream: 'website_brand',
};
const now = new Date('2026-12-14T00:00:00Z');
const content = '🎓 Harbor Institute';
const stream: WorkstreamRow = {
  id: 'stream',
  key: 'website_brand',
  state: 'in_progress',
  revision: 4,
  brief_revision: 2,
  blocker: null,
  updated_at: now,
  fields: {
    'institution.name': {
      state: 'known',
      basis: 'user_confirmed',
      value: 'Harbor Institute',
    },
  },
  decided_paths: ['institution.name'],
  open_proposals: 0,
};
const source: InputRow = {
  id: 'source',
  workstream: 'website_brand',
  kind: 'text',
  label: 'Private note',
  content,
  source_uri: null,
  document_version_id: null,
  digest: sha256(content),
  observed_at: null,
  rights_basis: 'owned',
  created_by: 'actor',
  created_at: now,
  redacted_at: null,
};
const request = {
  expectedBriefRevision: 2,
  intent: 'Suggest an introduction.',
  selection: { inputId: 'source', start: 2, end: 18 },
};

void test('projects exact retained Unicode passage and current protected brief', () => {
  const result = projectLaunchSource(stream, source, scope, request);
  assert.deepEqual(result.context.passages, [
    { inputId: 'source', start: 2, text: 'Harbor Institute' },
  ]);
  assert.deepEqual(result.context.decidedPaths, ['institution.name']);
  assert.equal(result.context.baseBriefRevision, 2);
  assert.equal(result.source.digest, sha256(content));
  assert.ok(!('authority' in result));
  assert.deepEqual(
    projectLaunchSource(
      stream,
      { ...source, workstream: null },
      scope,
      request,
    ),
    result,
  );
});

void test('refuses redacted, unrelated, unresolved or untrusted source data', () => {
  for (const change of [
    { redacted_at: now },
    { content: null },
    { digest: 'wrong' },
    { workstream: 'programs_curriculum' as const },
    { rights_basis: 'unknown' },
    { rights_basis: 'public_reference' },
    { kind: 'url' },
    { id: 'another-source' },
  ]) {
    assert.throws(
      () =>
        projectLaunchSource(stream, { ...source, ...change }, scope, request),
      { statusCode: 422 },
    );
  }
  assert.throws(
    () =>
      projectLaunchSource(stream, source, scope, {
        ...request,
        expectedBriefRevision: 1,
      }),
    { statusCode: 409 },
  );
  assert.throws(
    () =>
      projectLaunchSource(stream, source, scope, {
        ...request,
        selection: { ...request.selection, end: 19 },
      }),
    { statusCode: 422 },
  );
});
