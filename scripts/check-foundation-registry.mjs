import { existsSync, readFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { operationAccessProblems } from './operation-access.mjs';

const acceptance = process.argv.includes('--acceptance');
const registry = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL(
        '../docs/api/foundation/component-registry.json',
        import.meta.url,
      ),
    ),
    'utf8',
  ),
);
const openapi = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL('../packages/contracts/openapi/openapi.json', import.meta.url),
    ),
    'utf8',
  ),
);

const tiers = {
  'CORE-01': 'R',
  'CORE-02': 'R',
  'CORE-03': 'R',
  'CORE-04': 'R',
  'CORE-05': 'R',
  'CORE-06': 'R',
  'CORE-07': 'R',
  'CORE-08': 'R',
  'CORE-09': 'R',
  'AUTH-01': 'R',
  'AUTH-02': 'R',
  'AUTH-03': 'R',
  'AUTH-04': 'R',
  'AUTH-05': 'R',
  'AUTH-06': 'R',
  'AUTH-07': 'R',
  'AUTH-08': 'R',
  'DATA-01': 'R',
  'DATA-02': 'V',
  'DATA-03': 'R',
  'DATA-04': 'R',
  'DATA-05': 'D',
  'DATA-06': 'D',
  'DATA-07': 'D',
  'REL-01': 'R',
  'REL-02': 'R',
  'BIZ-01': 'V',
  'BIZ-02': 'V',
  'BIZ-03': 'V',
  'BIZ-04': 'V',
  'BIZ-05': 'V',
  'BIZ-06': 'D',
  'BIZ-07': 'D',
  'BIZ-08': 'V',
  'PLAT-01': 'D',
  'PLAT-02': 'D',
  'PLAT-03': 'D',
  'PLAT-04': 'D',
  'PLAT-05': 'D',
  'PLAT-06': 'D',
  'TEST-01': 'R',
  'TEST-02': 'R',
  'TEST-03': 'R',
  'TEST-04': 'R',
  'TEST-05': 'R',
  'TEST-06': 'R',
  'TEST-07': 'R',
  'TEST-08': 'R',
};

const requiredVerified = new Set([
  ...Object.entries(tiers)
    .filter(([, tier]) => tier === 'R')
    .map(([id]) => id),
  'BIZ-01',
  'BIZ-02',
  'BIZ-03',
  'BIZ-04',
  'BIZ-05',
]);

const statuses = new Set([
  'identified',
  'implemented',
  'executed',
  'verified',
  'deferred',
  'blocked',
  'failed',
]);
const problems = [];
const components = registry.components;
if (!Array.isArray(components)) {
  problems.push('components must be an array');
}
const operations = new Map();
for (const [path, methods] of Object.entries(openapi.paths ?? {})) {
  for (const [method, operation] of Object.entries(methods)) {
    if (operation.operationId) {
      if (operations.has(operation.operationId)) {
        problems.push(`Duplicate operationId ${operation.operationId}`);
      }
      operations.set(operation.operationId, { path, method, operation });
    }
  }
}
const activeOperations = new Map();
const repoFile = (path) =>
  typeof path === 'string' &&
  !path.startsWith('/') &&
  !path.split('/').includes('..') &&
  existsSync(fileURLToPath(new URL(`../${path}`, import.meta.url)));
const seen = new Set();
for (const component of components ?? []) {
  if (seen.has(component.id)) {
    problems.push(`Duplicate component ${component.id}`);
  }
  seen.add(component.id);
  if (tiers[component.id] !== component.tier) {
    problems.push(
      `${component.id} tier ${component.tier} does not match inventory ${tiers[component.id]}`,
    );
  }
  if (!statuses.has(component.status)) {
    problems.push(`${component.id} has unknown status ${component.status}`);
  }
  if (component.tier === 'D' && component.status !== 'deferred') {
    const activation = component.activation;
    if (
      !activation ||
      !/^WS-0[1-9]$/.test(activation.workstream ?? '') ||
      typeof activation.reason !== 'string' ||
      activation.reason.length < 12 ||
      !Array.isArray(activation.operation_ids) ||
      !repoFile(component.owner_path) ||
      component.owner_path.startsWith('docs/') ||
      !Array.isArray(component.consumers) ||
      !component.consumers.some(
        (consumer) => repoFile(consumer) && !consumer.startsWith('docs/'),
      ) ||
      !Array.isArray(component.public_contracts) ||
      !component.public_contracts.some((contract) => contract !== 'deferred') ||
      !Array.isArray(component.test_refs) ||
      component.test_refs.length === 0 ||
      !component.test_refs.every(repoFile)
    ) {
      problems.push(`${component.id} has no complete activation contract`);
    } else {
      if (acceptance && component.status !== 'verified') {
        problems.push(`${component.id} activation is not verified`);
      }
      for (const id of activation.operation_ids) {
        const entry = operations.get(id);
        if (!entry) {
          problems.push(`${component.id} references unknown operation ${id}`);
          continue;
        }
        if (!entry.operation.responses) {
          problems.push(`${component.id} operation ${id} lacks responses`);
        }
        if (activeOperations.has(id)) {
          problems.push(`Operation ${id} has multiple activation owners`);
        }
        activeOperations.set(id, component.id);
      }
    }
  }
  if (component.tier === 'R' && component.status === 'deferred') {
    problems.push(`${component.id} was relabeled away from the required tier`);
  }
  if (!component.owner_path || !Array.isArray(component.test_refs)) {
    problems.push(`${component.id} is missing owner_path or test_refs`);
  }
  if (!Array.isArray(component.dependency_ids)) {
    problems.push(`${component.id} is missing dependency_ids`);
  }
  if (component.status === 'verified') {
    const evidence = component.evidence;
    if (
      !evidence ||
      typeof evidence.contains !== 'string' ||
      evidence.contains.length < 8
    ) {
      problems.push(
        `${component.id} verified status has no implementation evidence`,
      );
    } else {
      const haystack = component.test_refs
        .map((ref) =>
          readFileSync(
            fileURLToPath(new URL(`../${ref}`, import.meta.url)),
            'utf8',
          ),
        )
        .join('\n');
      if (!haystack.includes(evidence.contains)) {
        problems.push(
          `${component.id} evidence was not found in ${component.test_refs.join(', ')}`,
        );
      }
    }
    if (
      !Array.isArray(component.consumers) ||
      component.consumers.length === 0
    ) {
      problems.push(`${component.id} has no recorded consumer`);
    }
    if (
      component.consumers.length === 1 &&
      component.consumers[0] === 'packages/sdk' &&
      !String(component.owner_path).startsWith('packages/sdk')
    ) {
      problems.push(`${component.id} records only the SDK as a consumer`);
    }
  }
  if (
    component.id === 'AUTH-01' &&
    component.verification_mode !== 'test-issuer'
  ) {
    problems.push(
      'AUTH-01 must record verification_mode test-issuer until a live provider is approved',
    );
  }
}
for (const id of Object.keys(tiers)) {
  if (!seen.has(id)) {
    problems.push(`registry is missing ${id}`);
  }
}

const demandDrivenSurfaces = {
  tasks: 'BIZ-06',
  notifications: 'PLAT-01',
  files: 'PLAT-03',
  search: 'DATA-05',
  preferences: 'PLAT-05',
  geography: 'PLAT-06',
};
for (const [id, entry] of operations) {
  for (const segment of entry.path.split('/')) {
    const owner = demandDrivenSurfaces[segment];
    if (owner && activeOperations.get(id) !== owner) {
      problems.push(`OpenAPI operation ${id} has no activation for ${owner}`);
    }
  }
}

problems.push(
  ...operationAccessProblems({
    openapi,
    operations,
    components: components ?? [],
    activeOperations,
    readEvidence: (path) =>
      repoFile(path)
        ? readFileSync(
            fileURLToPath(new URL(`../${path}`, import.meta.url)),
            'utf8',
          )
        : '',
  }),
);

if (acceptance) {
  for (const component of components ?? []) {
    if (!requiredVerified.has(component.id)) {
      continue;
    }
    if (component.status !== 'verified' || component.test_refs.length === 0) {
      problems.push(`${component.id} is not verified with a test reference`);
    }
  }
}

if (problems.length > 0) {
  for (const problem of problems) {
    process.stderr.write(`${problem}\n`);
  }
  process.exit(1);
}

process.stdout.write(
  `${acceptance ? 'Foundation acceptance registry' : 'Foundation registry'} matches the component inventory.\n`,
);
