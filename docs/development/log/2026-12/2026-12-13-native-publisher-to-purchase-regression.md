# Native publisher-to-purchase regression

## Meaningful changes

Issue #134 / AR-13. Replaced direct insertion of operations, published curriculum, file upload intents, assets, rights grants, course structure, review decisions, publication manifests, offering versions, course associations and prices in the primary combined marketplace SQL regression. The actual Organization, Files, Programs and Commerce commands now create these records under restricted application authority. Native relationship and revenue-share commands were already exercised. The same natively published single-course offering and commercial prices drive existing free/paid purchase, fulfillment, adoption, asset authorization, refund and supplier earnings regressions. No new test-only routes, fixtures or product entities.

## Verification

Executed the expanded combined candidate SQL on approved disposable PostgreSQL in a rollback transaction. Verified activated file intent, manifest item with exact instruction grant, activity asset link, pinned offering association and two price records independently; all earlier lifecycle and authorization assertions passed. The database-level Files verification and activation calls supply synthetic external storage/scanner evidence, not actual bytes or provider verification. This is lower-level regression only, not product acceptance.

## Remaining work

Actual composed HTTP application acceptance must use the canonical generated SDK and external provider test adapters. Identity and permissions remain initial test bootstrap; the later deployment, class and enrollment portion still uses older database regression scaffolding. Native deployment is already governed by site qualification/operating authorization; class enrollment uses the delivery offering's tuition entitlement policy, distinct from acquiring curriculum IP rights. A buyer should publish its own local delivery offering and adopt the licensed course rather than implicitly treating the publisher's commercial license price as learner tuition. Existing qualification and authorization commands use clock_timestamp() while some effective-time reads use now(); execute a real multi-transaction application workflow rather than fabricate approved state or backdate rows in the rollback block. WS-00 migration allocation, API activation and latest CI remain outstanding. No primary writes.

## References

- [Issue #134](https://github.com/bryanhkelly/becomuna/issues/134)
- [Current API integration checkpoint](https://github.com/bryanhkelly/becomuna/commit/231777c3ce60e63339514a2e94acdb4a8de08727)
