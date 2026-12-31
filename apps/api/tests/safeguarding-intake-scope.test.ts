import assert from 'node:assert/strict';
import test from 'node:test';
import type { Principal } from '../src/foundation/context.js';
import { requireCareOperation } from '../src/modules/sis/safeguarding-intake-service.js';

const principal: Principal = {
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
  expiresAt: '2026-12-05T12:00:00Z',
  authenticationMethod: 'password',
  organizations: [
    {
      organizationId: 'organization',
      name: 'Synthetic',
      roles: [],
      experiences: [],
      operationIds: [],
    },
  ],
  workspace: {
    state: 'resolved',
    organizationId: 'organization',
    organizationName: 'Synthetic',
    operationId: 'operation',
    operationName: 'Operation',
    siteId: 'site',
    siteName: 'Site',
    siteScoped: true,
    siteRunsOperation: false,
    selectedSiteId: 'site',
    roles: ['room_facilitator'],
    capabilities: ['facilitate_room'],
    operationIds: ['operation', 'other'],
    organizationWide: false,
  },
};

void test('safeguarding session intake binds the selected site', () => {
  assert.equal(
    requireCareOperation(principal, 'operation', 'site', 'session'),
    'site',
  );
  assert.throws(() =>
    requireCareOperation(principal, 'operation', 'other-site', 'session'),
  );
});

void test('triage and personal intake cannot broaden a site selection', () => {
  assert.throws(() => requireCareOperation(principal, 'operation', 'site'));
  assert.throws(() =>
    requireCareOperation(principal, 'operation', 'site', 'guardian'),
  );
  assert.throws(() =>
    requireCareOperation(principal, 'other', undefined, 'class'),
  );
});

void test('delegated representation cannot submit as another person', () => {
  assert.throws(() =>
    requireCareOperation(
      {
        ...principal,
        representedPersonId: 'dependent',
        grantKind: 'delegated_representation',
        purpose: 'support',
      },
      'operation',
      undefined,
      'guardian',
    ),
  );
});

void test('personal enrollment and guardian intake may use no staff workspace', () => {
  const personal: Principal = {
    ...principal,
    organizations: [],
    workspace: {
      state: 'none',
      organizationId: null,
      organizationName: null,
      operationId: null,
      operationName: null,
      siteId: null,
      siteName: null,
      siteScoped: false,
      siteRunsOperation: false,
      selectedSiteId: null,
      roles: [],
      capabilities: [],
      operationIds: [],
      organizationWide: false,
    },
  };
  assert.equal(
    requireCareOperation(personal, 'operation', undefined, 'self'),
    null,
  );
  assert.equal(
    requireCareOperation(personal, 'operation', undefined, 'guardian'),
    null,
  );
  assert.throws(() =>
    requireCareOperation(personal, 'operation', undefined, 'session'),
  );
  assert.throws(() => requireCareOperation(personal, 'operation', undefined));
  assert.throws(() =>
    requireCareOperation(personal, 'operation', 'site', 'self'),
  );
});
