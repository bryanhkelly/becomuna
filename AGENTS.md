# Becomuna agent instructions

This file is the sole repository-wide standing instruction source. The [documentation index](docs/README.md) links to specialized standards and evidence. Historical directives, handoffs and log entries are not active assignments.

## Discover the assignment

1. Read [development state](docs/development/STATE.json), the assigned work specification and only the relevant [product domains](docs/product/README.md) and engineering standards.
2. Inspect current main, the designated integration target (which may be main), relevant open/draft PRs, existing implementations, actual contracts, tests and current acceptance. Main is the sole durable integration and release baseline; recover existing work from historical or scoped verification refs without recreating long-lived integration branches. Recover and reconcile before creating replacements.
3. Confirm ownership with the integration coordinator or the product owner's explicit assignment. Queued state is not an exclusive lock. Do not overwrite another agent's work. Continue independent authorized work through documented blockers; an unresolved migration allocation or merge approval blocks only the dependent action. If the designated integration ref is absent, report it, use current main for independent local development, and leave shared integration to the coordinator.
4. Use `npm run status:repo` and `npm run docs:inventory` for source facts; verify exact CI and target ledgers independently. Historical counts, green builds and source presence do not prove current functional or deployed acceptance.

## Canonical architecture

- Preserve dependency order: canonical database, Brentwood, Fastify HTTP API and generated SDK, then application screens. Use native Classes and shared credit/noncredit enrollment and gradebook; no Sections, invented Class Versions, parallel APIs, legacy engines or QA-only APIs.
- The logical model and authored migrations are authoritative; compile and verify generated schema. Generate OpenAPI from registered routes and SDK from OpenAPI. Never hand-edit generated artifacts.
- Follow [API development standards](docs/api/foundation/DEVELOPMENT-STANDARDS.md) and [module template](docs/api/foundation/MODULE-TEMPLATE.md). Extend the owning module; activate demand-driven components only for real consumers through the existing registry. Unactivated components remain unregistered.
- Protected reads/writes use the common transaction in `apps/api/src/foundation/database.ts`: verified actor, `becomuna_api_runtime`, then `SET LOCAL ROLE becomuna_app`. No direct protected pooled queries or browser-to-database access. Keep actor, represented subject, explicit selection, resolved workspace and effective grants distinct. Prove tenant isolation and denied operations under restricted non-owner roles; RLS alone is not evidence.
- [WS-00](docs/api/workstreams/WS-00.md) coordinates shared contracts and migration allocation. Preserve frozen migrations. Verify on approved isolated targets, use the existing runner with `BECOMUNA_ALLOW_DATABASE_MIGRATION=1`, and require separate owner authorization for primary `becomuna_v1` application. Disposable tests require `BECOMUNA_DISPOSABLE=1`. Never reset primary or rotate shared credentials as routine work.
- Claim a migration id before registering it: commit its `**Allocated:**` entry and the next manifest id in [PRIMARY-MIGRATION-SEQUENCE](docs/api/phases/PRIMARY-MIGRATION-SEQUENCE.md) to main first, then write the wrapper against the current last manifest entry. `npm run migrations:check` refuses a wrapper that guards the wrong predecessor or stale checksums, an unallocated migration and a register that disagrees with the manifest.
- Release the API before applying to primary a migration that changes how an existing command or read behaves; a migration that only adds may go first. Whoever applies to primary records it in the register in the same session, with who authorized it and the ledger checksums.

## Brentwood and application composition

Brentwood is the sole authenticated visual design authority. Import public `@becomuna/brentwood` exports and its stylesheet once at the root. No selector overrides, local design tokens, hardcoded visual appearance or competing primitives; application CSS is layout-only. Extend and verify missing patterns in Brentwood, then promote the exact approved artifact. Public partner branding is a separate surface, not a product-wide exception. Use native `ProductShell` skip navigation. Run `npm run brentwood:check`, `npm run brentwood:test` and installed `npm run brentwood:audit`; never weaken checks or bypass the approved pin.

Follow [web composition](docs/engineering/WEB-APPLICATION-COMPOSITION.md): shared scoped SDK, query and mutation lifecycle, feature components, common date policy and actual Brentwood controls. Keep presentation, transport and business decisions separate.

## Scope-specific standards

- [Capability restoration](docs/engineering/CAPABILITY-RESTORATION-STANDARD.md): CAN OS is the functional reference, Becomuna the architecture authority, Brentwood the visual authority; recover existing work and verify complete authenticated business outcomes.
- [Scenario-driven integration](docs/engineering/SCENARIO-DRIVEN-INTEGRATION-STANDARD.md) and [scenarios](docs/scenarios/README.md): Gate E experience completeness is distinct from Gate F functional acceptance. Registered Brentwood stubs are allowed only for assigned experience gates, never as production transaction success.
- Assigned scope, existing phase gates, shared integration ownership and separate primary authorization remain binding. Historical phases govern their own acceptance, not unrelated separately authorized work.

## Verification and integration

Follow [build/release guidance](docs/setup/BUILD-RELEASE-DEPLOYMENT.md). Main is protected: it accepts only a commit whose `verify` and `browser-regression` checks passed. Push the commit to a short-lived `verify/<topic>` branch, wait for both checks, then fast-forward main to it (`git push origin verify/<topic>:main`) and delete the branch. If main moved meanwhile, merge it into the branch and wait again. `npm install` installs a pre-push hook that runs `db:verify` and `migrations:check`, and loads the compiled schema when a disposable database is available; do not bypass it without the owner's agreement. Build SDK declarations before linting/typechecking consumers; regenerate contracts and SDK when canonical routes change. Isolate independent fixtures; do not reorder tests to hide interference, weaken assertions, bypass checks or fabricate evidence. Verify persisted results, authorization, lifecycle, retries and corrections. Browser acceptance uses the production build, canonical APIs, existing migrations and synthetic personas in a disposable database; route rendering is not command success.

The integration owner coordinates shared changes and merges. Keep main as the sole durable baseline; use short-lived scoped verification refs only when necessary for mandatory pre-merge CI. Update the active work record, relevant permanent contracts and dated evidence with each meaningful slice; distinguish implementation, verification and independent acceptance. Both canonical CI jobs, `verify` and `browser-regression`, must pass on the same proposed integration revision before merging to main. Confirm main, environment migration and deployment separately. Do not force-push or bypass repository protections. Record blockers and continue independent work.

## Definition of done

Complete actual implementation and acceptance, update affected permanent knowledge and existing capability/scenario registers, and record a uniquely named development log entry with exact revision, meaningful changes, evidence and limitations. The coordinator updates shared STATE.json, removes completed work specifications and satisfied dependencies, and preserves relevant history in Git. Use [development coordination](docs/development/README.md); run `npm run docs:check` and `npm run docs:test`. Do not keep completed assignments as active instructions or maintain competing registers.
