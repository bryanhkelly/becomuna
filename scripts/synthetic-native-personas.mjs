import { createHmac } from 'node:crypto';

export const syntheticNativePersonas = Object.freeze([
  {
    key: 'learner-harbor',
    personId: '10000000-0000-4000-8000-000000001001',
    accountId: '10000003-0000-4000-8000-000000001001',
    assignmentId: '10000006-0000-4000-8000-000000001001',
    organizationId: '10000000-0000-4000-8000-000000000013',
  },
  {
    key: 'learner-open-fields',
    personId: '10000000-0000-4000-8000-000000001002',
    accountId: '10000003-0000-4000-8000-000000001002',
    assignmentId: '10000006-0000-4000-8000-000000001002',
    organizationId: '10000000-0000-4000-8000-000000000014',
  },
  {
    key: 'teacher',
    personId: '10000000-0000-4000-8000-000000001003',
    accountId: '10000003-0000-4000-8000-000000001003',
    assignmentId: '10000006-0000-4000-8000-000000001003',
    organizationId: '10000000-0000-4000-8000-000000000013',
  },
  {
    key: 'facilitator',
    personId: '10000000-0000-4000-8000-000000001004',
    accountId: '10000003-0000-4000-8000-000000001004',
    assignmentId: '10000006-0000-4000-8000-000000001004',
    organizationId: '10000000-0000-4000-8000-000000000013',
  },
  {
    key: 'guardian',
    personId: '10000000-0000-4000-8000-000000001005',
    accountId: '10000003-0000-4000-8000-000000001005',
    assignmentId: '10000006-0000-4000-8000-000000001005',
    organizationId: '10000000-0000-4000-8000-000000000013',
  },
  {
    key: 'registrar',
    personId: '10000000-0000-4000-8000-000000001006',
    accountId: '10000003-0000-4000-8000-000000001006',
    assignmentId: '10000006-0000-4000-8000-000000001006',
    organizationId: '10000000-0000-4000-8000-000000000013',
  },
  {
    key: 'site-leader',
    personId: '10000000-0000-4000-8000-000000001007',
    accountId: '10000003-0000-4000-8000-000000001007',
    assignmentId: '10000006-0000-4000-8000-000000001007',
    organizationId: '10000000-0000-4000-8000-000000000013',
  },
  {
    key: 'partner-operator',
    personId: '10000000-0000-4000-8000-000000001008',
    accountId: '10000003-0000-4000-8000-000000001008',
    assignmentId: '10000006-0000-4000-8000-000000001008',
    organizationId: '10000000-0000-4000-8000-000000000016',
  },
  {
    key: 'platform-administrator',
    personId: '10000000-0000-4000-8000-000000001009',
    accountId: '10000003-0000-4000-8000-000000001009',
    assignmentId: '10000006-0000-4000-8000-000000001009',
    organizationId: '10000000-0000-4000-8000-000000000001',
  },
  {
    key: 'unrelated-tenant-administrator',
    personId: '10000000-0000-4000-8000-000000001010',
    accountId: '10000003-0000-4000-8000-000000001010',
    assignmentId: '10000006-0000-4000-8000-000000001010',
    organizationId: '10000000-0000-4000-8000-000000000099',
  },
]);

export function syntheticNativeEmail(personId) {
  return `persona-${personId.slice(-12)}@example.invalid`;
}

export function syntheticInvitationCode(secret, persona) {
  return `native-${createHmac('sha256', secret)
    .update(persona.personId)
    .digest('base64url')}`;
}
