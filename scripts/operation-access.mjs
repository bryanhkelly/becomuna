const bootstrap = new Map([
  ['requestEmailCode', ['post', '/api/v1/auth/email-codes']],
  ['signInByEmail', ['post', '/api/v1/auth/email-sessions']],
  ['resetPassword', ['post', '/api/v1/auth/password-resets']],
  ['getLiveness', ['get', '/api/v1/health/live']],
  ['getReadiness', ['get', '/api/v1/health/ready']],
  ['createAuthSession', ['post', '/api/v1/auth/sessions']],
  ['acceptAccessInvitation', ['post', '/api/v1/auth/registrations']],
  // Site sign-up: the account does not exist yet; the emailed code is the proof.
  ['requestSiteSignup', ['post', '/api/v1/site-signups']],
  [
    'completeSiteSignup',
    ['post', '/api/v1/site-signups/{challengeId}/completion'],
  ],
  // Account sign-up: likewise, the emailed code is the proof.
  ['requestAccountSignup', ['post', '/api/v1/account-signups']],
  [
    'completeAccountSignup',
    ['post', '/api/v1/account-signups/{challengeId}/completion'],
  ],
  // A child under 13 has no account; a parent decides from theirs.
  ['requestChildAccount', ['post', '/api/v1/child-account-requests']],
  // Two-step sign-in: the password was verified; the emailed code is the proof.
  ['createTwoStepSession', ['post', '/api/v1/auth/two-step-sessions']],
]);

function bearerOnly(security) {
  return (
    Array.isArray(security) &&
    security.length > 0 &&
    security.every((scheme) => Object.hasOwn(scheme, 'bearerAuth'))
  );
}

function evidenceExists(record, component, readEvidence) {
  const path = record.test_ref;
  if (
    typeof path !== 'string' ||
    !path.startsWith('apps/api/tests/integration/') ||
    !component.test_refs?.includes(path) ||
    typeof record.positive !== 'string' ||
    record.positive.length < 8 ||
    typeof record.negative !== 'string' ||
    record.negative.length < 8 ||
    record.positive === record.negative
  ) {
    return false;
  }
  const evidence = readEvidence(path);
  return (
    evidence.includes(record.positive) && evidence.includes(record.negative)
  );
}

export function operationAccessProblems({
  openapi,
  operations,
  components,
  activeOperations,
  readEvidence,
}) {
  const problems = [];
  const exceptions = new Map();
  for (const component of components) {
    if (component.operation_access === undefined) {
      continue;
    }
    if (!Array.isArray(component.operation_access)) {
      problems.push(`${component.id} operation_access must be an array`);
      continue;
    }
    for (const record of component.operation_access) {
      const id = record.operation_id;
      const entry = operations.get(id);
      if (
        !entry ||
        bootstrap.has(id) ||
        exceptions.has(id) ||
        component.status !== 'verified' ||
        !['public', 'purpose-token'].includes(record.mode) ||
        !/^WS-0[1-9]$/.test(record.workstream ?? '') ||
        entry.path !== record.path ||
        entry.method !== record.method ||
        (component.tier === 'D' && activeOperations.get(id) !== component.id) ||
        typeof record.policy !== 'string' ||
        record.policy.length < 20 ||
        !evidenceExists(record, component, readEvidence)
      ) {
        problems.push(`${component.id} has invalid access evidence for ${id}`);
        continue;
      }
      exceptions.set(id, record);
    }
  }

  for (const [id, entry] of operations) {
    const security = entry.operation.security ?? openapi.security ?? [];
    const known = bootstrap.get(id);
    if (known && entry.method === known[0] && entry.path === known[1]) {
      continue;
    }
    const record = exceptions.get(id);
    if (!record) {
      if (!bearerOnly(security)) {
        problems.push(`Operation ${id} requires bearer authentication`);
      }
      continue;
    }

    if (record.mode === 'public') {
      if (
        !Array.isArray(entry.operation.security) ||
        entry.operation.security.length !== 0
      ) {
        problems.push(`Public operation ${id} must declare security: []`);
      }
      continue;
    }

    const scheme = record.security_scheme;
    const definition = openapi.components?.securitySchemes?.[scheme];
    const supported =
      definition?.type === 'http' && definition.scheme === 'bearer';
    const apiKey =
      definition?.type === 'apiKey' &&
      ['header', 'query'].includes(definition.in);
    if (
      typeof scheme !== 'string' ||
      scheme === 'bearerAuth' ||
      (!supported && !apiKey) ||
      !Array.isArray(entry.operation.security) ||
      entry.operation.security.length !== 1 ||
      Object.keys(entry.operation.security[0]).length !== 1 ||
      !Object.hasOwn(entry.operation.security[0], scheme)
    ) {
      problems.push(`Purpose-token operation ${id} lacks its explicit scheme`);
    }
  }
  return problems;
}
