# ADR-004: Brentwood delivery

- Status: Implemented package-delivery mechanism; whole-system visual approval remains separate.
- Context: Brentwood is an alpha package delivered as a verified CI artifact rather than a stable registry release. Repository visibility and npm package publication are distinct; the historical private-repository assumption is not an access guarantee.
- Decision: Retain the exact verified tarball inside the Becomuna repository, depend on it by file URL only from `apps/web`, and verify checksum, provenance, lockfile integrity, and package compilation. Never copy presentation source.
- Alternatives: Floating Git dependency, local unpacked source, expired CI-only installation, or changing Brentwood's private publication policy.
- Consequences: Fresh checkout is reproducible; repository visibility and access control must be verified separately. Future package updates require an explicit new artifact and verification decision; this pin does not establish a stable or whole-system lock.

Current package identity and acceptance evidence: [Brentwood dependency evidence](../setup/brentwood-dependency.md).
