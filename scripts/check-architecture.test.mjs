import assert from 'node:assert/strict';
import test from 'node:test';
import { architectureViolations } from './check-architecture.mjs';

function problems(path, source) {
  return architectureViolations(path, source);
}

test('foundation must not import application modules', () => {
  const path = '/apps/api/src/foundation/leak.ts';
  const source = `import { createLearningService } from '../modules/learning/service.js';\nexport const leak = createLearningService;\n`;
  const result = problems(path, source);
  assert.equal(result.length, 1);
  assert.match(result[0], /foundation imports module/);
});

test('modules may import shared foundation exports', () => {
  const path = '/apps/api/src/modules/learning/service.ts';
  const source = `import { ApiError } from '../../foundation/errors.js';\nexport const allowed = ApiError;\n`;
  assert.deepEqual(problems(path, source), []);
});

test('modules must not import sibling module internals', () => {
  const path = '/apps/api/src/modules/learning/service.ts';
  const source = `import { createConferenceService } from '../conferences/service.js';\nexport const copied = createConferenceService;\n`;
  const result = problems(path, source);
  assert.equal(result.length, 1);
  assert.match(result[0], /imports private module conferences/);
});

test('modules must not dynamic-import sibling module internals', () => {
  const path = '/apps/api/src/modules/learning/service.ts';
  const source = `export const copied = () => import('../conferences/service.js');\n`;
  const result = problems(path, source);
  assert.equal(result.length, 1);
  assert.match(result[0], /imports private module conferences/);
});

test('routes must not import persistence', () => {
  const path = '/apps/api/src/modules/learning/routes.ts';
  const source = `import * as repository from './repository.js';\nexport const route = repository;\n`;
  const result = problems(path, source);
  assert.equal(result.length, 1);
  assert.match(result[0], /route imports persistence/);
});

test('SDK must not import platform UI', () => {
  const path = '/packages/sdk/src/client-lifecycle.ts';
  const source = `import { useEffect } from 'react';\nexport const x = useEffect;\n`;
  const result = problems(path, source);
  assert.equal(result.length, 1);
  assert.match(result[0], /SDK imports platform UI/);
});

test('API and SDK must not import Brentwood', () => {
  const path = '/packages/sdk/src/index.ts';
  const source = `import { Button } from '@becomuna/brentwood';\nexport const x = Button;\n`;
  const result = problems(path, source);
  assert.equal(result.length, 1);
  assert.match(result[0], /imports Brentwood/);
});

test('module services must not redefine pagination helpers', () => {
  const path = '/apps/api/src/modules/example/service.ts';
  const source = `
function pageInput(query: { limit?: number; cursor?: string }) {
  const limit = limitOf(query.limit);
  const after = query.cursor ? decodeCursor(query.cursor) : null;
  return { limit, fetchLimit: limit + 1, after };
}
`;
  const result = problems(path, source);
  assert.equal(result.length, 3);
  assert.ok(result.some((item) => item.includes('local pageInput')));
  assert.ok(
    result.some((item) => item.includes('duplicates foundation pagination')),
  );
});

test('module services must use attributed principal wrappers', () => {
  const path = '/apps/api/src/modules/example/service.ts';
  const source = `
export function example(database: Database, credential: string) {
  return withSessionPrincipal(database, credential, false, async (sql, principal) => {
    requireCommandAttribution(principal);
    return sql.query('SELECT 1');
  });
}
`;
  const result = problems(path, source);
  assert.equal(result.length, 1);
  assert.match(result[0], /withAttributedPrincipal/);
});

test('module services must not repeat workspace checks inside attributed principal', () => {
  const path = '/apps/api/src/modules/example/service.ts';
  const source = `
export function example(database: Database, credential: string) {
  return withAttributedPrincipal(database, credential, true, async (sql, principal) => {
    requireWorkspaceSelection(principal);
    return sql.query('SELECT 1');
  });
}
`;
  const result = problems(path, source);
  assert.equal(result.length, 1);
  assert.match(result[0], /should not repeat requireWorkspaceSelection/);
});

test('module services must use workspace principal wrappers', () => {
  const path = '/apps/api/src/modules/example/service.ts';
  const source = `
export function example(database: Database, credential: string) {
  return withSessionPrincipal(database, credential, true, async (sql, principal) => {
    requireWorkspaceSelection(principal);
    return sql.query('SELECT 1');
  });
}
`;
  const result = problems(path, source);
  assert.equal(result.length, 1);
  assert.match(result[0], /withWorkspacePrincipal/);
});

test('module routes must not pair attribution checks', () => {
  const path = '/apps/api/src/modules/example/routes.ts';
  const source = `
export async function assertContext(principal: Principal) {
  requireCommandAttribution(principal);
  requireWorkspaceSelection(principal);
}
`;
  const result = problems(path, source);
  assert.equal(result.length, 1);
  assert.match(result[0], /requireAttributedWorkspace/);
});

test('module sources must not pair withSessionPrincipal and requireAttributedWorkspace', () => {
  const path = '/apps/api/src/modules/example/private-award-artifact.ts';
  const source = `
export function example(database: Database, credential: string) {
  return withSessionPrincipal(database, credential, true, async (sql, principal) => {
    requireAttributedWorkspace(principal);
    return sql.query('SELECT 1');
  });
}
`;
  const result = problems(path, source);
  assert.equal(result.length, 1);
  assert.match(result[0], /withAttributedPrincipal/);
});

test('modules must not import requireCommandAttribution outside scope helpers', () => {
  const path = '/apps/api/src/modules/example/service.ts';
  const source = `import { requireCommandAttribution } from '../../foundation/context.js';\nexport const x = requireCommandAttribution;\n`;
  const result = problems(path, source);
  assert.equal(result.length, 1);
  assert.match(result[0], /must not import requireCommandAttribution/);
});

test('safeguarding scope helper may import requireCommandAttribution', () => {
  const path = '/apps/api/src/modules/sis/safeguarding-intake-service.ts';
  const source = `import { requireCommandAttribution } from '../../foundation/context.js';\nexport const x = requireCommandAttribution;\n`;
  assert.deepEqual(problems(path, source), []);
});

test('modules must not import withPrincipal from foundation context', () => {
  const path = '/apps/api/src/modules/example/service.ts';
  const source = `import { withPrincipal } from '../../foundation/context.js';\nexport const x = withPrincipal;\n`;
  const result = problems(path, source);
  assert.equal(result.length, 1);
  assert.match(result[0], /must not import withPrincipal/);
});

test('module services must not repeat attributed workspace inside wrapper', () => {
  const path = '/apps/api/src/modules/example/service.ts';
  const source = `
export function example(database: Database, credential: string) {
  return withAttributedPrincipal(database, credential, true, async (sql, principal) => {
    requireAttributedWorkspace(principal);
    return sql.query('SELECT 1');
  });
}
`;
  const result = problems(path, source);
  assert.equal(result.length, 1);
  assert.match(result[0], /should not repeat requireAttributedWorkspace/);
});
