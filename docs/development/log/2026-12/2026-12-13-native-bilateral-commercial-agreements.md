# Native bilateral commercial agreement lifecycle

## Meaningful changes

Issue #134 / AR-13. Existing institutional affiliation and revenue_share_agreements remain authoritative. Added four proposed nullable fields to the existing revenue-share table for explicit proposer, decision actor, decision time and outcome, plus a decision-completeness check and immutable revision trigger. No new table or settlement ledger. Supplier proposes explicit basis points; distributor accepts or rejects, supplier may withdraw a pending proposal. Both command parties need organization-wide finance and manager authority. Typed owner-scoped history includes proposed, accepted, rejected and withdrawn revisions. The exact accepted revision is required by the existing compensation predicate and pinned in the distribution mandate. New revisions do not silently replace previous negotiated terms.

## Verification

Exact candidate DDL, functions, and combined regression executed in a rollback transaction on approved disposable PostgreSQL. Native affiliation proposal and acceptance, commercial proposal, rejection, withdrawal, bilateral acceptance, changed retries, self-acceptance denial, foreign inventory isolation, immutable accepted terms and deletion denial passed. Rejected and withdrawn compensation cannot authorize paid listings. Existing free/paid purchase, adoption, refund and supplier earnings regressions passed using the accepted 70-percent revision created by business commands. Independent rollback readback zero agreements, relationships, orders and payables; candidate signature absent. Preceding pricing revision passed both CI jobs in run 49223148276.

## Remaining work

Canonical delta is now eleven nullable fields and five checks across three existing tables; staged compiler and fresh/upgrade catalog checks are updated. WS-00 allocation and exact-head CI still required. Neither these candidate commands nor their proposed grants are activated in the registered API. Multiple accepted revisions can coexist with explicit selection; no automatic replacement or payout. Accepted terms cannot be edited or withdrawn as a pending proposal; termination and future-effective policy require coordinated operational review. The full combined SQL regression still uses some historical setup inserts and synthetic provider inputs; not product acceptance. No primary writes.

## References

- [Issue #134](https://github.com/bryanhkelly/becomuna/issues/134)
- [Prior verified pricing implementation](https://github.com/bryanhkelly/becomuna/commit/4bea401228a98b04a1eceeabe48f0d93e120e942)
