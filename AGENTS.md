# Becomuna agent notes

The API foundation in `docs/api/foundation/` is the current backend standard. `docs/api/foundation/DEVELOPMENT-STANDARDS.md` is the permanent rule for later API changes. `docs/api/workstreams/WS-00.md` records shared ownership of the foundation contracts.

- Extend `apps/api` through a module that follows `MODULE-TEMPLATE.md`.
- Keep one generated SDK in `packages/sdk`.
- Call database commands through the transaction boundary in `apps/api/src/foundation/database.ts`.
- Activate demand-driven components through the component registry when a real business consumer exists; unactivated components remain unregistered.
- WS-00 owns migration allocation and application to primary `becomuna_v1`. Verify on an approved isolated target first and use the existing migration runner with `BECOMUNA_ALLOW_DATABASE_MIGRATION=1`.
- Disposable tests require `BECOMUNA_DISPOSABLE=1`.

## Agent discovery and definition of done

Read this file, then [development state](docs/development/STATE.json) and the assigned work specification. Read only the applicable [product domain](docs/product/README.md) and engineering standards from the [documentation index](docs/README.md). Inspect actual source, tests, contracts and existing PRs before implementation. Do not load all historical directives.

At completion, reconcile existing work, verify actual business outcomes, update affected permanent knowledge and existing capability/scenario registers, and add a unique development log entry with exact evidence. The integration owner updates shared STATE.json and removes completed work specifications. Do not keep completed assignments as active work or invent verification results. Run `npm run docs:check` and `npm run docs:test`. See [development coordination](docs/development/README.md).

## Documentation authority

- Start with [the documentation index](docs/README.md). This file supplies standing rules; domain standards refine them, current source and generated contracts establish implemented behavior, and dated evidence establishes only the acceptance actually exercised.
- For consolidation work, inspect the designated integration branch and its [checkpoint](docs/engineering/CONSOLIDATION-CHECKPOINT.md) in addition to main. Main is the release baseline, not the only place where existing work may be found.
- Historical setup directives, handoffs, candidate descriptions and past phase gates are not new assignments. Preserve their evidence; do not follow obsolete branch, migration or stop instructions over the current assignment and standing rules.

## Canonical architecture

- Preserve dependency order: database, design system, canonical API and generated SDK, then application screens.
- The logical model and authored migration bodies are authoritative; compile and verify generated schema. Never hand-edit generated OpenAPI or SDK artifacts.
- Use native Classes and shared credit/noncredit enrollment and gradebook architecture. Do not introduce Sections, invented Class Versions, or competing legacy implementations.
- Protected reads and writes use the verified actor within one restricted transaction: `becomuna_api_runtime`, then `SET LOCAL ROLE becomuna_app`. Do not query protected data directly on pooled connections.
- Prove tenant isolation, authorized success, and denied operations using restricted non-owner roles. RLS alone is not evidence.
- Continue independent work through documented blockers without bypassing authorization or inventing QA-only APIs.

## Integration and current-state discovery

- Re-read current main, open and draft pull requests, relevant branches, and current acceptance evidence before beginning work. Historical instructions and counts are not current status.
- Run `npm run status:repo` to inspect the checkout. Reserve migration identifiers with WS-00 after inspecting the manifest and concurrent work; a computed next identifier is not an allocation.
- Follow the assigned work scope and the existing serial integration owner. Historical phases govern their own acceptance, not unrelated separately authorized reporting or application work. Do not infer acceptance from source presence.
- Work on a reconciled branch. Do not merge or push directly to main until both canonical CI jobs, `verify` and `browser-regression`, have passed on the same proposed integration revision. Confirm the post-merge main revision and deployment independently.
- Do not weaken checks, bypass repository protections, or change a frozen migration. Record remaining blockers instead of claiming green. Primary migration application requires separate owner authorization.
- This is the sole repository-wide agent instruction source; tool-specific entry points link here.
- Keep this file limited to standing rules; record dated milestones, environment ledgers, and revision-specific verification in the relevant evidence files.

## Brentwood: mandatory application contract

Brentwood is the only visual design authority for the authenticated product. Import public exports from `@becomuna/brentwood` and its stylesheet once at the root. Never override its selectors, define design tokens, hardcode colors, typography, borders, shadows or component appearance, or introduce competing primitives. Application styles are layout-only. If a pattern is missing, extend and verify Brentwood first, then promote its exact approved artifact. Public partner-site content is a separate branding surface, not a product-wide exception. Run `npm run brentwood:check`, `npm run brentwood:test` and, after installation, `npm run brentwood:audit` before integrating every web change. Do not weaken either gate or change the approved package pin to bypass a failure. Use the native skip-navigation behavior provided by `ProductShell`; do not add a competing shell control. The canonical CI workflow requires both the `verify` and `browser-regression` jobs to pass on the same revision. Browser acceptance uses the production build, existing migrations, synthetic personas and canonical HTTP API, never a separate implementation or a shared database.

## Capability restoration: mandatory implementation standard

For missing or incomplete CAN OS capabilities, follow [CAPABILITY-RESTORATION-STANDARD.md](docs/engineering/CAPABILITY-RESTORATION-STANDARD.md). Restore business outcomes using current Becomuna architecture, canonical APIs and generated SDK, and Brentwood. Build missing canonical dependencies within assigned ownership, verify complete authenticated workflows, and integrate through existing gates. This standard does not supersede phase boundaries, integration ownership or separate primary migration authorization.

## Scenario-driven integration: mandatory for assigned business scenarios

Follow [SCENARIO-DRIVEN-INTEGRATION-STANDARD.md](docs/engineering/SCENARIO-DRIVEN-INTEGRATION-STANDARD.md) and [scenario index](docs/scenarios/README.md). Distinguish Gate E experience completeness from Gate F functional completeness. Use registered, authorized Brentwood stubs only for the assigned experience gate, never as production transaction success. Preserve existing phase gates, serial integration ownership, canonical CI requirements and separate primary migration authorization.

## Verification discipline

- Build the SDK before linting or typechecking consumers of its compiled declarations. Regenerate contracts and SDK when canonical routes change. Follow [build guidance](docs/setup/BUILD-RELEASE-DEPLOYMENT.md).
- Isolate independent scenarios. Do not move tests merely to mask fixture interference, weaken assertions to obtain green CI, or substitute route rendering for completed commands and persisted outcomes. Explicit multi-step scenarios may share state within their own lifecycle.
- Keep actor, represented person, explicit request selection, resolved workspace and effective authorization distinct. See the [API development standards](docs/api/foundation/DEVELOPMENT-STANDARDS.md).

## Web composition and shared application behavior

Follow [WEB-APPLICATION-COMPOSITION.md](docs/engineering/WEB-APPLICATION-COMPOSITION.md). Compose route pages from feature components, use the scope-aware SDK query hook and shared mutation lifecycle, and use the common date display policy. Component tests exercise actual Brentwood controls; canonical authenticated browser and API acceptance remain required.
