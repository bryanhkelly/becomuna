export interface SessionScopeData {
  actor: { personId: string };
  context: { grantId: string };
  workspace: {
    operationId: string | null;
    siteId: string | null;
  };
}

export function namedScope(
  session: SessionScopeData | undefined,
  organizationId: string,
): string {
  return [
    session?.actor.personId || 'anonymous',
    session?.context.grantId || 'no-grant',
    organizationId || 'no-organization',
    session?.workspace.operationId || 'no-operation',
    session?.workspace.siteId || 'no-site',
  ].join(':');
}
