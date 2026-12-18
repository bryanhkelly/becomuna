# Becomuna documentation index

Start here to find the right authority. Earlier directives and evidence remain available for traceability; they do not all describe the current implementation.

## Standing engineering rules

- [Repository instructions](../AGENTS.md): architecture, security, ownership and acceptance.
- [API development standards](api/foundation/DEVELOPMENT-STANDARDS.md) and [module template](api/foundation/MODULE-TEMPLATE.md): backend boundaries.
- [Web application composition](engineering/WEB-APPLICATION-COMPOSITION.md): SDK access, query, mutation and component ownership.
- [Notification channel standard](engineering/NOTIFICATION-CHANNEL-STANDARD.md): message classes and which channels carry each one.
- [Capability restoration standard](engineering/CAPABILITY-RESTORATION-STANDARD.md): recovery before rebuilding and complete vertical delivery.
- [Scenario-driven integration standard](engineering/SCENARIO-DRIVEN-INTEGRATION-STANDARD.md): experience versus functional acceptance.
- [Document intelligence](engineering/DOCUMENT-INTELLIGENCE.md): engine-independent extraction contract, coverage dispositions, engines and recovered Hadalian dispositions.
- [Open-source toolkit engines](engineering/OPEN-SOURCE-TOOLKIT.md): replaceable upstream engines behind Becomuna-owned contracts and adopted versions.
- [Knowledge production persistence](engineering/KNOWLEDGE-PRODUCTION-PERSISTENCE.md): owner-approved logical-model reconciliation for issue #118.
- [AI execution contracts](engineering/AI-EXECUTION.md): typed job admission, centralized routing, provider adapters, durable dispatch seams and execution provenance.

## Agent entry points

- [Product knowledge](product/README.md): business rules, domain ownership and source entry points.
- [Development coordination](development/README.md), [machine-readable state](development/STATE.json), and [development log](development/log): work discovery and evidence. Use `npm run docs:status` and `npm run docs:log` to render current projections.
- Run `npm run docs:check` and `npm run docs:test` before integration. Use `npm run docs:inventory` for generated source inventory (registered operations, declared route paths, example environment key names, migration inventory and Brentwood package identity). The existing `npm run brentwood:audit` checks actual installed component use.

## Integration and release

- [Consolidation checkpoint](engineering/CONSOLIDATION-CHECKPOINT.md): dated branch dispositions, verified revision, gaps and closure order.
- [Build, release and deployment](setup/BUILD-RELEASE-DEPLOYMENT.md): commands and environment boundaries.
- [Brentwood dependency evidence](setup/brentwood-dependency.md) and [integration audit](engineering/BRENTWOOD-INTEGRATION-AUDIT.md).
- [Migration manifest](../packages/database/schema/migrations/manifest.json) and [primary migration evidence](api/phases/PRIMARY-MIGRATION-SEQUENCE.md): source order versus environment history.
- [GitHub Actions](https://github.com/bryanhkelly/becomuna/actions): verify the exact revision, not merely the latest green badge.

## Contracts and business coverage

- [Database model](../packages/database/model/README.md) and [database API handoff](../packages/database/docs/API-HANDOFF.md).
- [API foundation references](api/foundation), [API conventions](api/foundation/API-CONVENTIONS.md), [consumption guide](api/foundation/CONSUMPTION-GUIDE.md), [OpenAPI](../packages/contracts/openapi/openapi.json), and [generated SDK](../packages/sdk).
- [Capability registry](capabilities/README.md), [registry data](capabilities/registry.csv), and [database coverage](../packages/database/coverage/CAPABILITY-COVERAGE.md).
- [Business scenarios](scenarios/README.md), [coverage matrix](scenarios/SCENARIO-COVERAGE-MATRIX.md), [gap register](scenarios/CAPABILITY-GAP-REGISTER.md), and [stub registry](scenarios/STUB-REGISTRY.md).

## Historical evidence and assignments

- [Development log](development/log): concise historical setup and completed-phase evidence, with immutable links to retired originals.
- [API phase index](api/phases/README.md), [remaining phase contracts and evidence](api/phases), [workstream handoffs](api/workstreams), [application evidence](application), and [architecture decisions](architecture), [database import evidence](setup/database-import.md), [capability disposition](capabilities/retirement-register.md), and [classroom rehearsal evidence](engineering/CLASSROOM-REHEARSAL-EVIDENCE.md).
- [Transcript restoration](engineering/ACADEMIC-TRANSCRIPT-RESTORATION.md), [enrollment restoration](engineering/ENROLLMENT-RESTORATION-EVIDENCE.md), and [communications boundaries](engineering/INTERNAL-COMMUNICATIONS-BOUNDARIES.md).

## Interpreting status

A directive defines intended work, a registry maps capabilities, source proves implementation presence, and executable evidence proves only the exercised behavior. Green isolated CI does not prove primary migration, deployment or comprehensive business acceptance. Re-read current main and the assigned integration base, active ownership, open/draft PRs and branch ancestry. Run `npm run status:repo` for current checkout inventory. Verify target ledgers independently. Update dated evidence instead of embedding changing counts in standing rules.
