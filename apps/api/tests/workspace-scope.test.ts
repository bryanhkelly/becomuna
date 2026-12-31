import assert from 'node:assert/strict';
import test from 'node:test';
import type { Sql } from '../src/foundation/database.js';
import { ApiError } from '../src/foundation/errors.js';
import {
  type Principal,
  type WorkspaceRow,
  listActorWorkspaces,
  projectWorkspace,
  requireAttributedWorkspace,
  requireResourceInWorkspace,
  siteIsPartOfOperation,
} from '../src/foundation/context.js';

const ORG = '00000000-0000-4000-8000-000000000001';
const OTHER_ORG = '00000000-0000-4000-8000-000000000002';
const OP = '00000000-0000-4000-8000-000000000011';
const OTHER_OP = '00000000-0000-4000-8000-000000000012';
const SITE = '00000000-0000-4000-8000-000000000021';
const OTHER_SITE = '00000000-0000-4000-8000-000000000022';

function row(
  role: string,
  scope: {
    operation?: string | null;
    site?: string | null;
    /** An operation-scoped role listed at the operation's placed site. */
    placed?: boolean;
  } = {},
): WorkspaceRow {
  return {
    organization_id: ORG,
    organization_name: 'Synthetic organization',
    operation_id: scope.operation ?? null,
    operation_name: scope.operation ? 'Synthetic operation' : null,
    site_id: scope.site ?? null,
    site_name: scope.site ? 'Synthetic site' : null,
    role_code: role,
    permission_code: 'read_attendance',
    site_scoped: Boolean(scope.site) && !scope.placed,
  };
}

function principal(
  rows: WorkspaceRow[],
  selection: { operationId?: string; siteId?: string } = {},
): Principal {
  return {
    sessionId: 'session',
    accountId: 'account',
    actorPersonId: 'actor',
    representedPersonId: 'actor',
    grantId: 'grant',
    grantKind: 'self',
    purpose: null,
    digest: 'digest',
    givenName: 'Synthetic',
    familyName: 'Actor',
    representedGivenName: 'Synthetic',
    representedFamilyName: 'Actor',
    expiresAt: '2026-12-06T12:00:00Z',
    authenticationMethod: 'password',
    ...projectWorkspace(rows, selection),
  };
}

const notFound = (error: unknown) =>
  error instanceof ApiError && error.statusCode === 404;

void test('site-confined staff are scoped to their single site', () => {
  const site = principal([
    row('room_facilitator', { operation: OP, site: SITE }),
  ]);
  assert.equal(site.workspace.siteId, SITE);
  assert.equal(site.workspace.siteScoped, true);
  assert.equal(site.workspace.selectedSiteId, null);
});

void test('a site leader works in a program that runs only at their site', () => {
  const leads = (whole: boolean) =>
    principal([
      row('site_leader', { site: SITE }),
      {
        ...row('site_leader', { operation: OP, site: SITE }),
        site_runs_operation: whole,
      },
    ]).workspace;
  const alone = leads(true);
  assert.equal(alone.operationId, OP);
  assert.equal(alone.siteScoped, true);
  assert.equal(alone.siteRunsOperation, true);
  assert.equal(alone.organizationWide, true);
  assert.equal(siteIsPartOfOperation(alone), false);
  // A program that also runs elsewhere stays out of reach as a whole.
  const shared = leads(false);
  assert.equal(shared.operationId, OP);
  assert.equal(shared.siteRunsOperation, false);
  assert.equal(siteIsPartOfOperation(shared), true);
  // Without a chosen program there is no whole program to work on.
  const several = principal([
    {
      ...row('site_leader', { operation: OP, site: SITE }),
      site_runs_operation: true,
    },
    {
      ...row('site_leader', { operation: OTHER_OP, site: SITE }),
      site_runs_operation: true,
    },
  ]).workspace;
  assert.equal(several.operationId, null);
  assert.equal(siteIsPartOfOperation(several), true);
});

void test('programs at a led site are listed only once leaders may work in them', async () => {
  const read = async (permission: string) => {
    const asked: string[] = [];
    const led: WorkspaceRow = {
      ...row('site_leader', { site: SITE }),
      permission_code: permission,
    };
    const sql: Pick<Sql, 'query'> = {
      query: ((text: string) => {
        asked.push(text);
        return Promise.resolve({
          rows: text.includes('site_leader_operations')
            ? [
                {
                  site_id: SITE,
                  operation_id: OP,
                  operation_name: 'Synthetic operation',
                  whole: true,
                },
              ]
            : [led],
        });
      }) as Sql['query'],
    };
    const { rows } = await listActorWorkspaces(sql);
    return { asked: asked.length, operations: rows.map((r) => r.operation_id) };
  };
  assert.deepEqual(await read('manage_organization'), {
    asked: 1,
    operations: [null],
  });
  assert.deepEqual(await read('write_enrollment'), {
    asked: 2,
    operations: [null, OP],
  });
});

void test('an incidental site role does not make operation-wide staff site-scoped', () => {
  const mixed = principal([
    row('teacher', { operation: OP }),
    row('room_facilitator', { operation: OP, site: SITE }),
  ]);
  // The site remains resolved metadata; it does not narrow authority.
  assert.equal(mixed.workspace.siteId, SITE);
  assert.equal(mixed.workspace.siteScoped, false);
  assert.equal(mixed.workspace.selectedSiteId, null);
  const organizationWide = principal([
    row('administrator'),
    row('room_facilitator', { operation: OP, site: SITE }),
  ]);
  assert.equal(organizationWide.workspace.siteScoped, false);
});

void test('an operation role placed at a one-site operation is not site-confined', () => {
  const operation = principal([
    row('teacher', { operation: OP, site: SITE, placed: true }),
  ]);
  assert.equal(operation.workspace.siteId, SITE);
  assert.equal(operation.workspace.siteScoped, false);
  assert.equal(operation.workspace.organizationId, ORG);
  assert.doesNotThrow(() =>
    requireResourceInWorkspace(operation, {
      organization_id: ORG,
      operation_id: OP,
      site_id: null,
    }),
  );
  // The placed site remains selectable as an explicit narrowing.
  const selected = principal(
    [row('teacher', { operation: OP, site: SITE, placed: true })],
    { siteId: SITE },
  );
  assert.equal(selected.workspace.siteId, SITE);
  assert.equal(selected.workspace.siteScoped, true);
  assert.equal(selected.workspace.selectedSiteId, SITE);
});

void test('an explicit site selection scopes the workspace to that site', () => {
  const mixed = principal(
    [
      row('teacher', { operation: OP }),
      row('room_facilitator', { operation: OP, site: SITE }),
    ],
    { siteId: SITE },
  );
  assert.equal(mixed.workspace.siteId, SITE);
  assert.equal(mixed.workspace.siteScoped, true);
  assert.equal(mixed.workspace.selectedSiteId, SITE);
});

void test('selecting a site outside the workspace is not found', () => {
  assert.throws(
    () =>
      principal([row('room_facilitator', { operation: OP, site: SITE })], {
        siteId: OTHER_SITE,
      }),
    notFound,
  );
});

void test('online work without a site stays reachable to staff whose site is inferred', () => {
  const site = principal([
    row('room_facilitator', { operation: OP, site: SITE }),
  ]);
  const online = { organization_id: ORG, operation_id: OP, site_id: null };
  assert.doesNotThrow(() => requireResourceInWorkspace(site, online));
  const mixed = principal([
    row('teacher', { operation: OP }),
    row('room_facilitator', { operation: OP, site: SITE }),
  ]);
  assert.doesNotThrow(() => requireResourceInWorkspace(mixed, online));
});

void test('an explicit site narrows strictly, including work without a site', () => {
  const selected = principal(
    [
      row('teacher', { operation: OP }),
      row('room_facilitator', { operation: OP, site: SITE }),
    ],
    { siteId: SITE },
  );
  assert.doesNotThrow(() =>
    requireResourceInWorkspace(selected, {
      organization_id: ORG,
      operation_id: OP,
      site_id: SITE,
    }),
  );
  assert.throws(
    () =>
      requireResourceInWorkspace(selected, {
        organization_id: ORG,
        operation_id: OP,
        site_id: null,
      }),
    notFound,
  );
});

void test('site-confined staff cannot reach another site, operation or tenant', () => {
  const site = principal([
    row('room_facilitator', { operation: OP, site: SITE }),
  ]);
  for (const scope of [
    { organization_id: ORG, operation_id: OP, site_id: OTHER_SITE },
    { organization_id: ORG, operation_id: OTHER_OP, site_id: null },
    { organization_id: OTHER_ORG, operation_id: OP, site_id: null },
  ]) {
    assert.throws(() => requireResourceInWorkspace(site, scope), notFound);
  }
});

void test('operation-wide staff reach every site of their operation but no other tenant', () => {
  const operation = principal([row('teacher', { operation: OP })]);
  assert.doesNotThrow(() =>
    requireResourceInWorkspace(operation, {
      organization_id: ORG,
      operation_id: OP,
      site_id: OTHER_SITE,
    }),
  );
  assert.throws(
    () =>
      requireResourceInWorkspace(operation, {
        organization_id: OTHER_ORG,
        operation_id: OP,
        site_id: null,
      }),
    notFound,
  );
});

void test('participants without a workspace defer to database grants only when allowed', () => {
  const learner = principal([]);
  assert.equal(learner.workspace.state, 'none');
  const scope = { organization_id: ORG, operation_id: OP, site_id: null };
  assert.doesNotThrow(() =>
    requireResourceInWorkspace(learner, scope, { participants: true }),
  );
  assert.throws(() => requireResourceInWorkspace(learner, scope), notFound);
  assert.throws(
    () =>
      requireResourceInWorkspace(learner, undefined, { participants: true }),
    notFound,
  );
});

void test('workspace expansion reads every page of a large network', async () => {
  const operationIds = Array.from(
    { length: 230 },
    (_, index) => `00000000-0000-4000-9000-${String(index).padStart(12, '0')}`,
  );
  const calls: unknown[][] = [];
  const sql = {
    query: (text: string, params: unknown[] = []) => {
      if (text.includes('actor_workspaces')) {
        return Promise.resolve({
          rows: [
            { ...row('administrator'), permission_code: 'read_directory' },
            { ...row('administrator'), permission_code: 'read_attendance' },
          ],
        });
      }
      calls.push(params);
      const [, limit, after] = params as [string, number, string | null];
      const start = after ? operationIds.indexOf(after) + 1 : 0;
      return Promise.resolve({
        rows: operationIds
          .slice(start, start + limit)
          .map((id) => ({ id, name: 'Synthetic operation' })),
      });
    },
  } as unknown as Parameters<typeof listActorWorkspaces>[0];
  const { rows } = await listActorWorkspaces(sql);
  const expanded = new Set(
    rows.filter((item) => item.operation_id).map((item) => item.operation_id),
  );
  assert.equal(expanded.size, operationIds.length);
  assert.equal(calls.length, 3);
});

void test('attributed commands require self context before workspace selection', () => {
  const actor = principal([row('administrator')]);
  assert.doesNotThrow(() => requireAttributedWorkspace(actor));
  const selectionRequired: Principal = {
    ...actor,
    workspace: { ...actor.workspace, state: 'selection_required' },
  };
  const delegated: Principal = {
    ...selectionRequired,
    representedPersonId: 'another-person',
  };
  assert.throws(
    () => requireAttributedWorkspace(delegated),
    /Restore that person’s own context/,
  );
  assert.throws(
    () => requireAttributedWorkspace(selectionRequired),
    /Choose an organization workspace/,
  );
  assert.doesNotThrow(() => requireAttributedWorkspace(principal([])));
});

/** The organization choices as first written: every row looks through all rows. */
function organizationsByRow(rows: WorkspaceRow[]) {
  const seen = new Set<string>();
  return rows
    .map((item) => {
      const own = rows.filter(
        (other) => other.organization_id === item.organization_id,
      );
      const may = (permission: string) =>
        own.some((other) => other.permission_code === permission);
      return {
        organizationId: item.organization_id,
        name: item.organization_name,
        roles: [...new Set(own.map((other) => other.role_code))],
        experiences: [
          ...(may('read_learner') ? ['learner'] : []),
          ...(may('guardian_relationship') ? ['family'] : []),
        ],
        operationIds: [
          ...new Set(own.flatMap((other) => other.operation_id ?? [])),
        ],
      };
    })
    .filter(
      (item) => !seen.has(item.organizationId) && seen.add(item.organizationId),
    );
}

void test('one pass over the rows lists the same organizations in the same order', () => {
  let state = 7;
  const pick = <T>(choices: readonly T[]): T => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return choices[Math.floor((state / 2_147_483_648) * choices.length)] as T;
  };
  for (let round = 0; round < 300; round += 1) {
    const rows = Array.from({ length: round % 40 }, () => {
      const organization = pick(['c', 'a', 'd', 'b']);
      const operation = pick([null, '3', '1', '2']);
      return {
        ...row(pick(['registrar', 'teacher', 'site_leader']), {
          operation: operation && `${organization}${operation}`,
        }),
        organization_id: organization,
        // A name that differs between rows: the first one is kept.
        organization_name: pick(['First name', 'Second name']),
        permission_code: pick([
          'read_attendance',
          'read_learner',
          'guardian_relationship',
        ]),
      };
    });
    assert.deepEqual(
      projectWorkspace(rows).organizations,
      organizationsByRow(rows),
    );
  }
});

void test('a workspace of many operations is described without rereading its rows', () => {
  const reads = { count: 0 };
  const rows = Array.from({ length: 4_000 }, (_, index) => {
    const base = row('organization_admin', { operation: `op-${index % 400}` });
    return Object.defineProperty(base, 'organization_id', {
      enumerable: true,
      get: () => {
        reads.count += 1;
        return ORG;
      },
    });
  });
  assert.equal(projectWorkspace(rows).workspace.operationIds.length, 400);
  assert.ok(reads.count <= rows.length * 5, `${reads.count} reads`);
});
