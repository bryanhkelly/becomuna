// @architecture-fixture forbidden
// @architecture-path apps/api/src/modules/example/routes.ts
export async function assertContext(principal: Principal) {
  requireCommandAttribution(principal);
  requireWorkspaceSelection(principal);
}