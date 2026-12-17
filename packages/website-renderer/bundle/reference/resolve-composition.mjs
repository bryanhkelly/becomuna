/** Resolve only authoritative declarative definitions; never infer executable layouts from IDs. */
export function resolveComposition(registry, compositionId) {
  const stored = registry.getComposition(compositionId);
  if (!Array.isArray(stored?.regions) || stored.regions.length === 0) {
    throw new Error('Composition has no regions: ' + compositionId);
  }
  return {
    id: compositionId,
    regions: stored.regions,
    family: stored.family ?? null,
    source: 'registry',
  };
}
