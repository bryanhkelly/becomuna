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
  operationId = session?.workspace.operationId || '',
  siteId = session?.workspace.siteId || '',
): string {
  return [
    session?.actor.personId || 'anonymous',
    session?.context.grantId || 'no-grant',
    organizationId || 'no-organization',
    operationId || 'no-operation',
    siteId || 'no-site',
  ].join(':');
}
