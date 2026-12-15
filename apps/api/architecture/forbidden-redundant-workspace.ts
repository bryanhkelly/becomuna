// @architecture-fixture forbidden
// @architecture-path apps/api/src/modules/example/service.ts
export function example(
  database: Database,
  credential: string,
) {
  return withAttributedPrincipal(database, credential, true, async (sql, principal) => {
    requireWorkspaceSelection(principal);
    return sql.query('SELECT 1');
  });
}