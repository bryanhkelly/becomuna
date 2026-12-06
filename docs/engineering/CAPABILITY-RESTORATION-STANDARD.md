# Capability Restoration Standard

## Purpose and applicability

This permanent standard applies whenever a missing or incomplete CAN OS business capability is identified for restoration in Becomuna. An assignment must identify the capability and intended outcome. Execute the complete implementation, not merely an assessment or plan. Respect explicit assignment boundaries, active phase gates and the repository's integration ownership rules.

## 1. Sources of authority

- CAN OS is the functional reference: workflows, business rules, configurations, permissions, user experiences and outcomes. It is not the architectural or visual authority.
- Current Becomuna main, its canonical model and established engineering standards govern implementation. Follow the root AGENTS.md, API foundation DEVELOPMENT-STANDARDS.md, MODULE-TEMPLATE.md and current applicable phase instructions.
- Canonical HTTP APIs, OpenAPI and packages/sdk are the integration contracts.
- Brentwood is the authenticated application's sole visual and interaction authority.
- Where legacy behavior conflicts with security, integrity or current architecture, preserve the intended business outcome through the canonical design. Record material differences and their rationale.

## 2. Discover and reconcile before creating

1. Inspect current main and the designated integration branch, if active. Synchronize with the assigned work base and inspect applicable repository instructions, active ownership, migrations, contracts, components and tests.
2. Trace the CAN OS capability through its business workflows, roles, state transitions, data, configuration, screens and downstream consumers. Record the reference revision and relevant paths.
3. Map each applicable behavior to Becomuna as existing, partial, missing or intentionally superseded. Identify dependencies and acceptance scenarios.
4. Reuse and extend existing entities, services, authorization, components and lifecycle contracts before introducing new ones. Do not duplicate work underway elsewhere.
5. Proceed directly into implementation. If CAN OS evidence is unavailable, document the limitation, implement independently established requirements and do not claim unverified parity.

### 2.1 Mandatory discovery and recovery of existing work

Do not assume functionality absent from main has never been implemented. Before creating or substantially changing code:

1. Refresh remote references (for example, git fetch --all --prune). Enumerate open pull requests, including drafts, and remote branches in Becomuna and relevant canonical dependency repositories, including Brentwood where applicable. Inspect local branches when available and relevant closed but unmerged PRs. Paginate listings; do not rely on titles or branch names alone.
2. Search capability names, synonyms, affected entities, routes, components, migrations, tests and workstream identifiers. Inspect ancestry and actual diffs against the assigned integration base as well as main, commit history, reviews, checks and ownership. An open PR is not proof of missing functionality; an ancestor tip is not proof all behavior survived conflict resolution. Identify equivalent changes already integrated, including squash merges.
3. Record candidate PR numbers, branch names, head SHAs, divergence, functional coverage, verification status, ownership and gaps. Classify work as integrated, reusable, incomplete, actively owned, conflicting, superseded or obsolete.
4. Prefer completing or reconciling viable existing implementations over starting again. Where authorized, resume the existing PR or branch, or selectively integrate reviewed changes through the designated integration owner. Consolidate overlapping implementations. Never blindly merge stale branches or replay migrations without checking the current ledger, allocation and schema.
5. Coordinate with active owners before modifying their branches or PRs or integrating overlapping work. Continue independent work if coordination is blocked. Do not overwrite uncommitted changes, force-push, delete branches or close PRs merely because they appear stale. Retire superseded work only through authorized cleanup after verifying unique changes are preserved or intentionally rejected.
6. Revalidate recovered work against current main, architecture, security, Brentwood, API/SDK contracts, migration integrity and all applicable acceptance gates. Prior green checks do not establish current acceptance.
7. Repeat relevant PR and branch discovery before integration to detect concurrent changes. Record each candidate's disposition and any access or ownership limitations in the completion report. If discovery is unavailable, state what could not be inspected; do not claim no prior work exists.

## 3. Complete vertical implementation

Implement all applicable layers as a coherent business capability:

- Canonical database model, migrations, integrity constraints, restricted commands and authorization policies.
- Domain services, repositories, typed projections and business lifecycle rules.
- Canonical Fastify HTTP APIs, OpenAPI contracts and regenerated SDK.
- Application routes, navigation, screens, interactions and configuration using the SDK.
- Administration, communications, notifications, audit/activity history, reporting and intelligence, and cross-role/downstream workflows where required.

Missing APIs or database capabilities are implementation dependencies, not reasons to leave the feature incomplete. Extend their canonical layers, subject to the applicable assignment and ownership boundaries. If a dependency belongs to another owner, provide an exact actionable handoff and continue independent work; do not declare the capability complete while a required dependency remains unresolved.

Use native Classes, common enrollment and shared credit/noncredit mechanisms. Do not recreate Sections, competing workflow engines, alternate APIs, parallel data models or separate QA infrastructure. Do not introduce speculative abstractions or implement unrelated features. Activate demand-driven components through the existing component registry only when a real consumer exists.

## 4. Database, API and security requirements

- Follow the API foundation module template, existing transaction boundary in apps/api/src/foundation/database.ts and established migration runner. Maintain one generated SDK in packages/sdk.
- Preserve organizational, operational, site, network, class and role boundaries, including actor/represented-subject distinctions and applicable guardian authority.
- Enforce authorization and business invariants server-side. Test both allowed and denied operations, cross-tenant access, revocation and lifecycle integrity as applicable.
- Use canonical commands and transactions for mutations; handle concurrency, retries, idempotency and corrections where applicable.
- Coordinate migration numbering and application with the designated integration/migration owner. Inspect the current ledger and allocation rather than relying on historical migration numbers. Never alter applied migration checksums.
- Verify migrations on an approved isolated environment first. Use the required migration/disposable environment guards. Primary becomuna_v1 application requires separate owner authorization; never infer that authorization from a feature assignment.
- No direct database access from application screens, mock production responses, hardcoded business data, bypassed authentication or temporary alternate contracts.
- Never embed credentials or require individual feature agents to create competing identity/provider integrations. Use the shared authentication and approved synthetic persona mechanisms.

## 5. Brentwood and application integration

- Use public exports from @becomuna/brentwood, the approved package artifact and stylesheet imported once at the root. Use existing components, patterns, layouts, tokens, icons and interaction behavior.
- Zero application-level visual overrides. Application styles are layout-only. No competing primitives, selector overrides, local design tokens or hardcoded component appearance.
- If a component or pattern is missing, extend and verify Brentwood itself, then promote its exact approved artifact through the established process. Do not bypass the design-system gate or pin.
- Public partner-site branding is a separate authorized surface, not an exception for the authenticated product.
- Preserve native ProductShell behavior, including skip navigation.
- Integrate the feature into applicable navigation, dashboards, settings and workflows. Support responsive and accessible interaction, loading, empty, error, validation, success and permission states.
- Run npm run brentwood:check and npm run brentwood:test before integrating web changes. Do not weaken existing gates.

## 6. Evidence-based verification

Build realistic authenticated scenarios through the canonical HTTP API and SDK and, for application changes, the production-built UI. Use existing migrations, approved isolated databases and synthetic personas; no separate implementation or shared test database.

Verify applicable behavior:

- Happy paths, required configuration, role-specific flows and downstream visibility.
- Negative paths, invalid input, denied actions and cross-organization isolation.
- Independent persisted-record readback, lifecycle transitions, integrity and reporting reconciliation.
- Concurrency, replay/idempotency, cancellation, correction and recovery.
- API/SDK contract consistency and existing business regression.
- Responsive UI, keyboard interaction, accessibility and Brentwood compliance.

Record actual commands, target environments (without secrets), scenario results, expected versus observed outcomes, relevant record identifiers and revision-specific evidence. Explain any genuinely inapplicable checks. Do not mistake a rendered screen, successful typecheck or isolated unit test for end-to-end acceptance. Do not fabricate execution evidence or weaken tests to obtain a pass.

The canonical CI verify and browser-regression jobs must pass on the same revision when required for integration. Follow current repository release gates and distinguish local, isolated database, CI and primary-environment results.

## 7. Integration, ownership and cleanup

- Work against current main and preserve concurrent changes. Follow the designated serial integration owner's process; this standard does not authorize reopening closed workstreams, bypassing phase gates or creating parallel integration owners.
- Resolve conflicts and regressions, regenerate contracts and SDK, and remove obsolete or duplicate implementations superseded by the assignment after verifying consumers.
- Integrate verified changes into main through the authorized repository process. Do not force-push or bypass branch protections.
- Apply migrations only to authorized targets through the canonical runner. Report primary migration status separately.
- Update applicable documentation, capability inventory and acceptance evidence.
- If blocked, continue independent portions, record the exact blocker, owner and next action, and distinguish implemented, verified, integrated and deployed status.

## 8. Definition of done

A capability is accepted only when all applicable conditions hold:

- Intended CAN OS business functionality is restored or improved, with intentional differences documented.
- Required database, service, API, SDK and application layers are complete and integrated; no unresolved required dependencies or placeholders.
- Security boundaries, persisted integrity and downstream outcomes are independently verified.
- Real authenticated end-to-end scenarios and applicable regression gates pass.
- Application changes are Brentwood compliant with zero visual overrides.
- Verified changes are integrated into main; migration and deployment status are accurately reported. Any required but unauthorized primary application remains an explicit release blocker.

Do not claim production readiness while a required acceptance or release gate remains unmet.

## 9. Required completion report

Provide a concise report containing:

1. Capability and CAN OS reference revision/paths.
2. Existing Becomuna functionality reused and intentional differences, including PR/branch discovery results, recovered commits, ownership coordination and disposition of overlapping work.
3. Implemented business behaviors and affected database, API, SDK, application and Brentwood layers.
4. Scenario and regression results, including negative cases and persisted readback.
5. Migration identifiers, isolated verification, primary application and deployment status.
6. Main commit or PR references and revision-specific CI evidence.
7. Cleanup performed, remaining blockers, limitations and ownership handoffs.

## Reusable assignment

> Restore the following missing capability: [description].
>
> Execute docs/engineering/CAPABILITY-RESTORATION-STANDARD.md in its entirety. Use CAN OS as the functional reference, Becomuna as the architectural authority, Brentwood as the design authority, and canonical APIs and generated SDK as integration contracts. Inspect open and draft PRs and relevant branches, recover and reconcile existing work before creating new implementations, build missing canonical dependencies, verify complete business workflows, resolve regressions and integrate verified work into main through the established ownership and release gates. Do not stop at analysis or partial implementation.
