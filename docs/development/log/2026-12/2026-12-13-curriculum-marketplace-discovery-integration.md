# Curriculum marketplace discovery and migration handoff

## Meaningful changes

Issue #134 / AR-13. Baseline 6304d31c69df2bdc8c5ac4ee6970fe632e316046. This checkpoint extends the existing commerce domain with a shared buyer-specific discovery/checkout predicate and three protected read projections. Model delta preserves existing tables and adds only the seven previously proposed nullable columns and four constraints. Candidate assembly order and activation dependencies are documented beside the SQL.

## Verification

Actual disposable PostgreSQL execution passed the expanded combined scenario: draft and withdrawn offers hidden, revoked distribution rights hide discovery and prevent order submission, title/supplier search, cursor, tenant denial, no unfulfilled purchase in library, supplier management history, active license after delisting, refunded historical license ineffective. Prior purchase, adoption, file authorization, refund and payable scenarios reran. Owner-only candidate reads verify authenticated actor and organization authority; no runtime grants, no actual HTTP/UI acceptance. Independent rollback and ACL check passed. No primary writes.

## Remaining work

Exact-main migration/compiler/CI and actual object download pending; restricted/private audience beyond all_active_organizations is not implemented. Management listing status is not per-buyer availability.

## References

- [Issue #134](https://github.com/bryanhkelly/becomuna/issues/134) for commit and integration coordination.
- [Canonical integration handoff](../../../../packages/database/schema/closure/curriculum-marketplace-integration.md).
