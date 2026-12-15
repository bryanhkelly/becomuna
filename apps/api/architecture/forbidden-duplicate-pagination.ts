// @architecture-fixture forbidden
// @architecture-path apps/api/src/modules/example/service.ts
function pageInput(query: { limit?: number; cursor?: string }) {
  const limit = limitOf(query.limit);
  const after = query.cursor ? decodeCursor(query.cursor) : null;
  return { limit, fetchLimit: limit + 1, after };
}