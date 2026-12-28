type Scope = { organizationId: string; operationId: string };
type Choice = { id: string; name: string };
type Decision =
  | { kind: 'ready' }
  | { kind: 'unavailable' }
  | ({ kind: 'organization' | 'operation' } & Choice);

export function learningDestination(
  path: '/discover' | `/discover/${string}` | `/register/${string}`,
  { organizationId, operationId }: Scope,
) {
  if (!organizationId) return path;
  const query = new URLSearchParams({ organizationId });
  if (operationId) query.set('operationId', operationId);
  return path + '?' + query.toString();
}

// URL values are hints only. Resolve each choice against the current session,
// and wait for the new organization's operations before resolving the next.
export function learningDecision(
  query: URLSearchParams,
  current: Scope,
  organizations: readonly { organizationId: string; name: string }[],
  operations: readonly Choice[],
): Decision {
  const orgs = query.getAll('organizationId');
  const ops = query.getAll('operationId');
  if (!orgs.length && !ops.length) return { kind: 'ready' };
  if (orgs.length !== 1 || !orgs[0] || ops.length > 1 || ops[0] === '')
    return { kind: 'unavailable' };
  // Participants without staff workspaces rely on resource-level API access.
  if (!organizations.length) return { kind: 'ready' };
  const org = organizations.find((item) => item.organizationId === orgs[0]);
  // A program can belong to an organization the person has no workspace in: a
  // leader at one church may join another's. The API decides what they can open.
  if (!org) return { kind: 'ready' };
  if (org.organizationId !== current.organizationId)
    return { kind: 'organization', id: org.organizationId, name: org.name };
  if (!ops.length || ops[0] === current.operationId) return { kind: 'ready' };
  const operation = operations.find((item) => item.id === ops[0]);
  return operation
    ? { kind: 'operation', id: operation.id, name: operation.name }
    : { kind: 'unavailable' };
}
