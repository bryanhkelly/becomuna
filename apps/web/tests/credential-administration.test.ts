import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  credentialStatement,
  credentialStatementDraft,
  credentialStatementErrors,
  credentialTransitionCandidates,
  latestCredentialVersions,
  type CredentialVersion,
} from '../src/lib/credential-administration-model.js';

function version(
  id: string,
  definitionId: string,
  revision: number,
  authorId: string,
  state: 'draft' | 'published' | 'retired',
): CredentialVersion {
  return {
    id,
    definitionId,
    revision,
    authorId,
    state,
    title: 'Certificate',
    kind: 'completion_certificate',
  } as CredentialVersion;
}

void test('latest credential revisions are selected per definition', () => {
  const first = version('a1', 'a', 1, 'author', 'published');
  const second = version('a2', 'a', 2, 'author', 'draft');
  const other = version('b1', 'b', 1, 'author', 'published');
  assert.deepEqual(latestCredentialVersions([second, first, other]), [
    second,
    other,
  ]);
});

void test('credential transition choices preserve independent approval and lifecycle', () => {
  const own = version('own', 'a', 1, 'actor', 'draft');
  const draft = version('draft', 'b', 1, 'other', 'draft');
  const published = version('published', 'c', 1, 'other', 'published');
  const retired = version('retired', 'd', 1, 'other', 'retired');
  const versions = [own, draft, published, retired];
  assert.deepEqual(
    credentialTransitionCandidates(versions, 'actor', 'published', false),
    [draft],
  );
  assert.deepEqual(
    credentialTransitionCandidates(versions, 'actor', 'retired', false),
    [published],
  );
  assert.deepEqual(
    credentialTransitionCandidates(versions, undefined, 'published', false),
    [],
  );
});

void test('a site leader can publish and retire their own credential versions', () => {
  const draft = version('draft', 'a', 1, 'actor', 'draft');
  const published = version('published', 'b', 1, 'actor', 'published');
  const versions = [draft, published];
  assert.deepEqual(
    credentialTransitionCandidates(versions, 'actor', 'published', true),
    [draft],
  );
  assert.deepEqual(
    credentialTransitionCandidates(versions, 'actor', 'retired', true),
    [published],
  );
  assert.deepEqual(
    credentialTransitionCandidates(versions, undefined, 'published', true),
    [],
  );
});

void test('an award statement is checked and sent only where it says something', () => {
  const blank = credentialStatementDraft();
  assert.deepEqual(credentialStatement(blank), {});
  const draft = {
    ...blank,
    summary: ' Listens well. ',
    skills: 'Listening, Prayer, listening, ',
    ends: 'months' as const,
    validMonths: '24',
    expiresOn: '2020-01-01',
    signatoryName: 'Miriam Cole',
  };
  assert.deepEqual(credentialStatement(draft), {
    summary: 'Listens well.',
    skills: ['Listening', 'Prayer'],
    validMonths: 24,
    signatoryName: 'Miriam Cole',
  });
  assert.deepEqual(
    Object.values(credentialStatementErrors(draft)).filter(Boolean),
    [],
  );
  const wrong = credentialStatementErrors(
    {
      ...blank,
      skills: Array.from({ length: 13 }, (_, n) => `skill ${n}`).join(','),
      ends: 'date',
      expiresOn: '2026-12-29',
      signatoryTitle: 'Director',
    },
    '2026-12-30',
  );
  assert.ok(wrong.skills && wrong.expiresOn && wrong.signatoryName);
  assert.ok(
    credentialStatementErrors({ ...blank, ends: 'months', validMonths: '1.5' })
      .validMonths,
  );
});
