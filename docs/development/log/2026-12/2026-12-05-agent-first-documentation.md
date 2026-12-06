# December 5, 2026 — agent-first documentation

## Meaningful changes

Established a short repository instruction entry point, machine-readable coordination state, seven bounded consolidation work specifications, 14 domain guides, unique development log entries, documentation checks and generated source inventory. Retired 15 superseded directives; retained substantive WS-03–08 requirements in their existing consumer contracts. Corrected the root check command to build the SDK before linting consumers. No application, API, database, SDK contract or Brentwood artifact changes.

## Verification

At revision 2ff903c, CI run 47626462124 passed the new documentation gate (159 Markdown files, zero errors and zero warnings), documentation test suite, generated inventory, production web build, architecture/Brentwood gates and lint. Formatting reported four files; the subsequent correction uses the exact CI-generated formatter diff. The resulting revision requires its own full CI acceptance.

The source inventory artifact contains 385 registered OpenAPI operations, 59 numbered migrations, 25 database scenario files, 93 distinct declared web paths, 39 example environment key names and the approved Brentwood source pin. These are generated source facts, not environment, permission or scenario acceptance. Do not manually maintain their counts elsewhere.

## Remaining work

Use [active state](../../STATE.json) for product reconciliation. Retain historical handoffs with unique unresolved evidence, migration provenance and active phase 04 requirements until their contents are reconciled. The documentation validator checks local link paths, registered work, dependency cycles, required sections and ownership; directory indexing is supported and fragment anchors are not validated. Full product acceptance remains separate.

## References

- [Reviewed revision](https://github.com/bryanhkelly/becomuna/commit/2ff903c7434d38fc4286a75e4a30e1e7dc04b698)
- [CI run](https://github.com/bryanhkelly/becomuna/actions/runs/47626462124)
- [Generated source inventory](https://github.com/bryanhkelly/becomuna/actions/runs/47626462124/artifacts/15977408998)
