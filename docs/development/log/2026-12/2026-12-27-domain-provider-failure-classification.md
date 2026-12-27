# Domain provider failure classification

## Meaningful changes

Domain provider errors expose the safe operation and failure kind (HTTP, transport, invalid response, correlation), with the HTTP status when available. A failed provisioning operation remains uncertain; the implementation never claims that a provider write was refused or retries it automatically. A duplicate matching provider hostname is ambiguous and stops provisioning instead of picking an arbitrary receipt.

## Verification

Nine focused domain-provider tests passed using the current source and installed dependencies, including read-before-write, uncertainty, malformed response, and ambiguous correlation. Full exact-revision CI and independent review remain required.

## Remaining work

Durable provider reconciliation and applying equivalent classification to other provider adapters; no API contract, deployment or migration changed.

## References

- [Domain provider](../../../../apps/api/src/modules/launch/domain-provider.ts)
