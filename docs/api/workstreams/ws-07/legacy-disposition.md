# WS-07 legacy disposition

- The prior `notifications` and `campaigns` modules are retired in favor of `communications`; their `ws07_*` database calls were incompatible with the previously verified restricted functions.
- Verified notification feed/read and campaign lifecycle commands are retained in the canonical communications repository.
- Manual notification enqueue and invalidation HTTP surfaces are retired because the conference transaction now materializes and invalidates intent automatically.
- CAN OS campaign retry policy is retained in `communications/policy.ts`; ambiguous provider outcomes are not retried without reconciliation.
- The prior campaign audience preview remains a bounded policy helper; persisted audience freezing is authoritative in PostgreSQL.
- Survey identity boundaries are retained from the canonical response commands; anonymous and confidential modes never expose escrow through normal projections.
