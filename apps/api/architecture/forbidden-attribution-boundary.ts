// @architecture-fixture forbidden
// @architecture-path apps/api/src/modules/example/service.ts
export function example(
  database: Database,
  credential: string,
) {
  return withPrincipal(database, credential, false, async (sql, principal) => {
    requireCommandAttribution(principal);
    return sql.query('SELECT 1');
  });
}