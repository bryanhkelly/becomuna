import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const root = new URL('../', import.meta.url);
const routes = readFileSync(new URL('src/workspace-routes.tsx', root), 'utf8');
const overview = readFileSync(
  new URL('src/pages/organization-page.tsx', root),
  'utf8',
);
const people = readFileSync(
  new URL('src/pages/institutional-people-page.tsx', root),
  'utf8',
);
const relationships = readFileSync(
  new URL('src/components/organization-partners.tsx', root),
  'utf8',
);
const classification = readFileSync(
  new URL('src/components/organization-classification.tsx', root),
  'utf8',
);
const settings = readFileSync(
  new URL('src/components/organization-settings.tsx', root),
  'utf8',
);
const accountSettings = readFileSync(
  new URL('src/pages/account-settings-page.tsx', root),
  'utf8',
);

const siteSettings = readFileSync(
  new URL('src/pages/site-settings-page.tsx', root),
  'utf8',
);

void test('institutional administration routes resolve through the shared app shell', () => {
  for (const route of [
    '/organizations/:organizationId',
    '/organizations/:organizationId/people',
    '/organizations/:organizationId/relationships',
    '/organizations/:organizationId/classification',
    '/organizations/:organizationId/settings',
    '/organizations/:organizationId/sites/:siteId/settings',
  ]) {
    assert.ok(routes.includes(`path: '${route}'`), route);
  }
});

void test('institutional administration uses the canonical supported operations', () => {
  const operationSources = [
    overview,
    people,
    relationships,
    classification,
    settings,
    siteSettings,
  ].join('\n');
  for (const operation of [
    '/api/v1/organizations/{organizationId}/operations',
    '/api/v1/organizations/{organizationId}/sites',
    '/api/v1/organizations/{organizationId}/spaces',
    '/api/v1/organizations/{organizationId}/sites/{siteId}',
    '/api/v1/organizations/{organizationId}/sites/{siteId}/transitions',
    '/api/v1/organizations/{organizationId}/sites/{siteId}/route-identity',
    '/api/v1/organizations/{organizationId}/person-directory',
    '/api/v1/organizations/{organizationId}/role-assignments',
    '/api/v1/organizations/{organizationId}/invitations',
    '/api/v1/organizations/{organizationId}/networks',
    '/api/v1/affiliations',
    '/api/v1/organizations/{organizationId}/tags',
    '/api/v1/organizations/{organizationId}/records',
  ]) {
    assert.ok(
      operationSources.includes(operation),
      `missing generated SDK operation path ${operation}`,
    );
  }
});

void test('personal choices are not institutional policy', () => {
  assert.match(accountSettings, /do not change institutional policy/);
  assert.match(accountSettings, /AccountSettingsPage as AccountSettingsLayout/);
  assert.match(accountSettings, /AccountIdentityCard/);
  assert.match(accountSettings, /AccountAppearancePreview/);
  assert.match(overview, /OrganizationSettings/);
  assert.match(
    settings,
    /\/api\/v1\/organizations\/\{organizationId\}\/settings/,
  );
  assert.doesNotMatch(
    settings + siteSettings,
    /\/api\/v1\/me\/channel-choices/,
  );
  assert.doesNotMatch(
    settings + siteSettings,
    /SettingsDirectory|SettingsPageIndex/,
  );
});

/** This is a drift check, not runtime acceptance. Gaps are deliberately
 * retained in the disposition until the owning experience is implemented.
 */
void test('reviewed administration and registration contracts have explicit field dispositions', () => {
  const document = JSON.parse(
    readFileSync(
      new URL('../../packages/contracts/openapi/openapi.json', root),
      'utf8',
    ),
  ) as {
    paths: Record<
      string,
      Record<
        string,
        {
          operationId?: string;
          parameters?: { in: string; name: string }[];
          requestBody?: { content: Record<string, { schema: WireSchema }> };
          responses?: Record<
            string,
            { content?: Record<string, { schema: WireSchema }> }
          >;
        }
      >
    >;
  };
  type Disposition = {
    visible?: string;
    internal?: string;
    gap?: string;
  };
  type WireSchema = {
    properties?: Record<string, WireSchema>;
    items?: WireSchema;
  };
  const reviewed: Record<string, { input?: Disposition; output: Disposition }> =
    {
      getOrganization: {
        output: {
          visible: 'name legalName status',
          internal: 'id entityRefId',
        },
      },
      getOrganizationSettings: {
        output: { visible: 'email timezone' },
      },
      updateOrganizationSettings: {
        input: { visible: 'email timezone', internal: 'id' },
        output: { visible: 'email timezone' },
      },
      listSites: {
        output: {
          visible: 'items.name items.kind items.timezone items.status',
          internal:
            'items.id items.organizationId items.entityRefId nextCursor',
        },
      },
      getSiteProfile: {
        output: {
          visible:
            'name kind timezone status organizationName organizationSlug siteSlug address details.description details.communityServed details.contactEmail details.contactPhone details.websiteUrl inPersonSpaces delivery mailingAddress',
          internal: 'organizationId siteId profileRevision',
        },
      },
      updateSiteProfile: {
        input: {
          visible: 'name timezone',
          internal:
            'id expected.siteId expected.organizationId expected.profileRevision expected.name expected.timezone expected.status',
        },
        output: {
          visible:
            'name kind timezone status organizationName organizationSlug siteSlug address details.description details.communityServed details.contactEmail details.contactPhone details.websiteUrl inPersonSpaces delivery mailingAddress',
          internal: 'organizationId siteId profileRevision',
        },
      },
      updateSiteSetupDetails: {
        input: {
          visible:
            'delivery address.line1 address.line2 address.city address.region address.postalCode address.country mailingAddress.line1 mailingAddress.line2 mailingAddress.city mailingAddress.region mailingAddress.postalCode mailingAddress.country description communityServed contactEmail contactPhone websiteUrl',
          internal:
            'id expected.siteId expected.organizationId expected.profileRevision expected.status',
        },
        output: {
          visible:
            'name kind timezone status organizationName organizationSlug siteSlug address details.description details.communityServed details.contactEmail details.contactPhone details.websiteUrl inPersonSpaces delivery mailingAddress',
          internal: 'organizationId siteId profileRevision',
        },
      },
      listStaffInvitations: {
        output: {
          visible:
            'items.givenName items.familyName items.email items.roleCode items.scopeKind items.scopeId items.state items.createdAt items.expiresAt items.acceptedAt items.withdrawnAt',
          internal:
            'items.invitationId items.assignmentId items.personId nextCursor',
        },
      },
      withdrawStaffInvitation: {
        input: { internal: 'assignmentId' },
        output: {
          visible: 'state withdrawnAt',
          internal: 'invitationId assignmentId',
        },
      },
      createStaffInvitation: {
        input: {
          visible: 'givenName familyName email roleCode scopeKind scopeId',
          internal:
            'assignmentId personId accountId grantId contactId emailInvitation',
        },
        output: {
          visible:
            'email invitationCode invitationExpiresAt roleCode scopeKind scopeId state emailDelivery',
          internal:
            'assignmentId personId organizationId invitationId accountId',
        },
      },
      listMyPendingRoleInvitations: {
        output: {
          visible:
            'items.roleName items.organizationName items.scopeKind items.scopeId',
          internal:
            'items.assignmentId items.roleCode items.organizationId nextCursor',
        },
      },
      acceptRoleAssignment: {
        output: { internal: 'assignmentId state validFrom' },
      },
      getSite: {
        output: {
          visible: 'name kind timezone status',
          internal: 'id organizationId operationId entityRefId revision',
        },
      },
      transitionSite: {
        input: { visible: 'action', internal: 'id expectedRevision' },
        output: {
          visible: 'name kind timezone status',
          internal: 'id organizationId operationId entityRefId revision',
        },
      },
      listSpaces: {
        output: {
          visible: 'items.name items.kind items.status items.capacity',
          internal: 'items.id items.siteId nextCursor',
        },
      },
      createSpace: {
        input: { visible: 'name kind capacity', internal: 'id siteId' },
        output: {
          visible: 'name kind status capacity',
          internal: 'id siteId',
        },
      },
      claimFriendlySiteIdentity: {
        input: { visible: 'organizationSlug siteSlug' },
        output: {
          internal: 'organizationId siteId organizationSlug siteSlug',
        },
      },
      resolveFriendlySiteIdentity: {
        output: {
          internal: 'organizationId siteId organizationSlug siteSlug',
        },
      },
      createManagedGoLink: {
        input: {
          visible: 'code startsAt expiresAt',
          internal: 'title siteId classId idempotencyKey',
        },
        output: { internal: 'id' },
      },
      listManagedGoLinks: {
        output: {
          visible:
            'items.code items.title items.state items.startsAt items.expiresAt items.revokedAt',
          internal: 'items.id items.kind items.classId items.siteId nextCursor',
        },
      },
      transitionManagedGoLink: {
        input: { visible: 'action' },
        output: { visible: 'state', internal: 'id' },
      },
      resolveGoLinkDestination: {
        output: {
          internal: 'id kind websiteId destination siteId classId',
        },
      },
    };

  function fields(schema: WireSchema | undefined, prefix = ''): string[] {
    return Object.entries(schema?.properties ?? {}).flatMap(([name, field]) => {
      const path = prefix + name;
      const child = field.items ?? field;
      return child.properties ? fields(child, path + '.') : [path];
    });
  }
  function declared(disposition: Disposition | undefined) {
    return Object.values(disposition ?? {}).flatMap((value) =>
      value.split(/\s+/).filter(Boolean),
    );
  }
  // Read executable SDK calls. Type aliases, comments and route constants alone
  // cannot establish a production binding.
  const calls = new Set<string>();
  for (const source of [
    settings,
    siteSettings,
    overview,
    routes,
    people,
    ...[
      'components/class-registration-link.tsx',
      'pages/go-link-page.tsx',
      'lib/site-setup-details.ts',
    ].map((file) => readFileSync(new URL('src/' + file, root), 'utf8')),
  ]) {
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression) &&
        node.expression.expression.text === 'client'
      ) {
        const path = node.arguments[0];
        if (path && ts.isStringLiteral(path))
          calls.add(node.expression.name.text + ' ' + path.text);
      }
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile('consumer.tsx', source, ts.ScriptTarget.Latest));
  }
  // Scope headers are supplied by the scoped SDK. Path identities select
  // records, cursor and limit drive traversal. Organization-wide free-text
  // search is intentionally omitted on a single class's links.
  const scope = ['organization', 'operation', 'site'].map(
    (name) => 'header.x-becomuna-' + name,
  );
  const remaining = new Set(Object.keys(reviewed));
  for (const [path, methods] of Object.entries(document.paths)) {
    for (const [method, operation] of Object.entries(methods)) {
      const id = operation.operationId;
      if (!id || !reviewed[id]) continue;
      assert.ok(
        calls.has(method.toUpperCase() + ' ' + path),
        id + ': missing production SDK call',
      );
      const review = reviewed[id];
      const expected = [
        ...scope,
        ...Array.from(path.matchAll(/\{(\w+)\}/g), (m) => 'path.' + m[1]),
      ];
      if (review.output.internal?.split(' ').includes('nextCursor'))
        expected.push('query.limit', 'query.cursor');
      if (id === 'listManagedGoLinks') expected.push('query.search');
      assert.deepEqual(
        (operation.parameters ?? []).map((p) => p.in + '.' + p.name).sort(),
        expected.sort(),
        id + ': parameter disposition drift',
      );
      const input = operation.requestBody?.content['application/json']?.schema;
      const response =
        operation.responses?.['200'] ?? operation.responses?.['201'];
      const output = response?.content?.['application/json']?.schema;
      assert.ok(output?.properties, `${id}: review changed response shape`);
      assert.deepEqual(
        fields(input).sort(),
        declared(review.input).sort(),
        `${id}: input field disposition drift`,
      );
      assert.deepEqual(
        fields(output).sort(),
        declared(review.output).sort(),
        `${id}: output field disposition drift`,
      );
      remaining.delete(id);
    }
  }
  assert.deepEqual([...remaining], [], 'reviewed operation removed or renamed');
});
