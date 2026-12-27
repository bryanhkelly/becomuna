# Website media delivery projection

## Meaningful changes

Index the authorized snapshot media once per delivery by its exact immutable identity tuple. Reject missing or ambiguous matches and invalid signed URL origins. An internal authorization-projection fault produces a safe server error instead of incorrectly classifying it as a tenant-editable invalid revision. No changes to the version registry, installed renderer identity, release bytes, or tenant authorization rules.

## Verification

Two focused tests passed against the current projection source, covering exact digests, origin deduplication, missing/ambiguous matches, size mismatch and invalid/unsafe URLs. Exact full renderer and API acceptance remain required.

## Remaining work

Further renderer-specific typed validation/operational failures, full pipeline integration and independent review.

## References

- [Website projection](../../../../apps/api/src/modules/launch/website-rendering.ts)
