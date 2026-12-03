# ADR-004: Brentwood delivery

- Status: Proposed
- Context: Brentwood is private, alpha, renamed, and currently delivered as a green CI package candidate rather than a stable registry release.
- Decision: Retain the exact verified tarball inside the private Becomuna repository, depend on it by file URL only from `apps/web`, and verify checksum, provenance, lockfile integrity, and package compilation. Never copy presentation source.
- Alternatives: Floating Git dependency, local unpacked source, expired CI-only installation, or changing Brentwood's private publication policy.
- Consequences: Fresh checkout is reproducible and access-controlled. Future package updates require an explicit new artifact and verification decision; this pin does not establish a stable or whole-system lock.
