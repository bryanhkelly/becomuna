# Becomuna — Solution Setup Directive

**Directive:** SETUP-001 · **Revision:** 1.0 · **Date:** December 2, 2026  
**Audience:** GitHub Copilot / solution foundation implementation agent  
**Target repository:** `bryanhkelly/becomuna` (proposed, private)  
**Scope:** Initialize the new solution, transfer the accepted database baseline, establish the Brentwood package dependency, and prepare a reproducible engineering environment for the subsequent API implementation directive.

## 1. Mission and execution instructions

Create a greenfield Becomuna solution, not a fork or refactor of CAN OS. Preserve or exceed the previous product's business capability without carrying forward its architectural debt. Follow the established sequence: **database → design system → API → application screens**.

This is a setup assignment, not an instruction to build the product APIs or wire application screens. Complete all independent setup work in cohesive passes. Resolve ordinary implementation defects without repeatedly requesting approval. If a dependency is blocked, document the evidence, continue with independent tasks, and return to the dependency when it is resolved. Do not silently declare a blocked requirement complete, make irreversible changes to a source repository, or invent business decisions.

Work in the new repository's `main` branch; do not leave parallel long-lived implementation branches. Respect existing branch protection and required checks. Keep commits cohesive and verify the remote result. Do not change the old CAN OS application or its database. Do not rename the design repository on the owner's behalf: the owner will rename it to `brentwood`.

## 2. Source repositories and observed baseline

The following was observed through GitHub on December 2, 2026. These are discovery baselines, **not approved import pins**. Recheck HEAD, release status, checks and source documentation at execution time. Select the latest *accepted, verified* revision rather than blindly copying the latest commit.

| Repository | Observed revision / status | Purpose |
|---|---|---|
| [`bryanhkelly/new-db`](https://github.com/bryanhkelly/new-db) | [`583dfb7af0407b61f7c32621310dc6f896c5b8ed`](https://github.com/bryanhkelly/new-db/commit/583dfb7af0407b61f7c32621310dc6f896c5b8ed), V0.4.7 candidate | Database source to transfer |
| [`bryanhkelly/design-system`](https://github.com/bryanhkelly/design-system) | [`c47d407dab84e714c7955c5b8bf28b51920da61a`](https://github.com/bryanhkelly/design-system/commit/c47d407dab84e714c7955c5b8bf28b51920da61a), Brentwood V1 alpha | Independent presentation package; owner will rename repo |
| [`bryanhkelly/can-os`](https://github.com/bryanhkelly/can-os) | Historical functional reference; Brentwood README cites `e8a513cded5e3140551f92e2ef464444b49f3324` as its source baseline | Product requirements and comparison only |
| `bryanhkelly/becomuna` | Proposed target; GitHub returned not found during discovery | New primary solution |
| `bryanhkelly/brentwood` | Proposed renamed design repo; GitHub returned not found during discovery | Future canonical source for Brentwood |

The two existing source repositories were confirmed private with `main` as the default branch. Do not infer from a not-found response alone that a repository does not exist; recheck under the authorized account before creating anything. The CAN OS HEAD was not independently inspected in this setup assessment.

### Known open acceptance conditions

- `new-db` README identifies V0.4.7, 397 tables, 2,977 columns and incomplete RLS. Recent agent feedback reports 2,978 observed columns and 38 protected tables rather than the README's 18. Treat counts as unresolved until regenerated from the exact selected revision and deployed catalog. Do not substitute missing grants for a tenant authorization design.
- The database README records PostgreSQL 16 verification and outstanding school-day, formal-semester, conference, funding, launch and impact-report replay. Prior agent feedback identifies Neon PostgreSQL 18 and a CI SQL/model mismatch; verify actual target version and fresh green checks, rather than assuming these are fixed.
- Brentwood's README describes an alpha candidate and non-reporting integration readiness; visual signoff and analytics/intelligence acceptance remain open. Its package is currently private, `@becomuna/brentwood@1.0.0-alpha.1`, with Node `>=24 <25` and React/React DOM peers `^19.2.0`. Do not claim stable `1.0.0` or a whole-system lock without the appropriate acceptance.
- The source integration document contains a local V1 candidate pin and an older green artifact using the retired package name `@becomuna/design-system`. Do not confuse them or use the older package as the new V1 dependency. Select the exact green V1 tarball with current package name, provenance and checksum.

Source documentation: [database README](https://github.com/bryanhkelly/new-db/blob/main/README.md), [Brentwood README](https://github.com/bryanhkelly/design-system/blob/main/README.md), [package manifest](https://github.com/bryanhkelly/design-system/blob/main/package.json), [application integration contract](https://github.com/bryanhkelly/design-system/blob/main/docs/APPLICATION-INTEGRATION.md). Resolve these paths against the renamed repository when available.

## 3. Ownership and dependency rules

| Asset | Owner after handoff | Rule |
|---|---|---|
| Logical data model, schema compiler, SQL, migrations, database verification | Becomuna | One canonical model and one migration authority after transfer |
| Design tokens, presentation primitives, components, archetypes, design accessibility | Brentwood | Consume immutable versioned package; never copy source into Becomuna |
| API, authorization, domain logic, persistence, generated SDK, application, reporting semantics | Becomuna | One canonical HTTP API and generated SDK |
| Existing CAN OS | Historical reference | Read-only; no legacy migrations or compatibility layer |

`new-db` remains the database authoring authority until the baseline is accepted and the cutover is documented. After cutover, all model and schema changes occur in Becomuna. The old database repo may remain available as a read-only historical reference; archive only with owner approval. Do not create bidirectional synchronization, a runtime git submodule for the database, or parallel schema definitions. Brentwood remains independently maintained, and Becomuna consumes it one-way. Backend packages must never import Brentwood or React UI components.

## 4. Target solution layout

Use a private TypeScript modular monorepo with npm workspaces, one committed lockfile and a single canonical build path. The following layout is the proposed baseline, not a requirement to populate empty business modules prematurely. Create minimal package manifests and documentation where needed; defer unused deployables until warranted.

```text
becomuna/
  .github/
    workflows/             # CI, schema checks, controlled migrations/deployment
    copilot-instructions.md
  apps/
    api/                   # HTTP host and composition root
    web/                   # future product application; package-consumer smoke only
    worker/                # reserved for future jobs; no placeholder service needed
  packages/
    database/              # canonical imported model, compiler, SQL, migrations, checks
    domain/                # business services and transaction rules (future)
    authorization/         # identity, scope and permissions (future)
    contracts/             # canonical OpenAPI artifact and validation/generation tooling
    sdk/                   # generated TypeScript client; no manual duplicate client
  tests/
    integration/           # clean DB, API host and package integration tests
    scenarios/             # future end-to-end business scenarios
  docs/
    architecture/          # ADRs and dependency rules
    capabilities/          # inventory and capability mapping
    setup/                 # provenance, readiness and setup execution evidence
    workflows/             # future business workflow definitions
  scripts/                 # shared reproducible setup commands where needed
  README.md
  package.json
  package-lock.json
  .nvmrc
  .env.example
  .gitignore
```

Retain the database's internal relative paths when importing; adapt the root command wrappers rather than rewriting a functioning compiler. Prefer package exports and explicit dependency direction over cross-package source imports. The domain should not depend on the HTTP host or UI; transport adapters and composition live outside domain rules. Persistence should be behind typed data-access boundaries, with transaction scope owned by the server. The generated SDK consumes the HTTP contract only.

## 5. Work package A — Initialize engineering foundation

1. Recheck GitHub repository availability and ownership. Create the private `becomuna` repo if absent and authorized; initialize `main`. If creation is unavailable, prepare the local solution and report exact missing permission. Do not reuse or overwrite CAN OS.
2. Establish npm workspaces, ESM conventions, strict TypeScript, formatting/linting, deterministic installs, package exports and root scripts. Pin exact Node 24.x and npm versions after reconciling Brentwood and the selected toolchain. The source integration documentation references Node 24.22.1; verify the actual accepted build version rather than introducing arbitrary drift. Commit `.nvmrc`, engines and package manager metadata; CI must use the same runtime as local development. Preserve Python requirements for the existing database compiler and pin a supported Python version based on its source requirements.
3. Decide the HTTP host and runtime in a short ADR. Recommended starting point: a conventional Node/TypeScript HTTP server with mature OpenAPI support, not a new framework invented for Becomuna. Compare the existing operational/deployment constraints and choose a single approach. Do not carry over historical framework choices automatically, invent multiple transports, or deploy a new worker just to satisfy directory layout. Record the chosen framework and rationale as a setup decision, not as owner-approved until reviewed.
4. Establish local, CI/test, and future deployment environment configuration. Validate required settings at startup; include `.env.example` with names and non-secret examples only. Use GitHub secrets or an approved secret manager for real credentials. Never commit tokens, raw DB URLs, auth secrets, or customer data. Do not require live third-party credentials for ordinary builds.
5. Provide one documented fresh-clone setup and root commands. Suggested names: `npm ci`, `npm run build`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run db:verify`, `npm run db:migrate`, `npm run contracts:check`, `npm run sdk:generate`, `npm run sdk:check`, and `npm run smoke`. Actual scripts must execute real checks; no always-green placeholders. If a command cannot yet be implemented due to a source gate, mark it pending in readiness documentation instead of creating a no-op.
6. Provide `.github/copilot-instructions.md` with the ownership rules, rebuild order, canonical HTTP/SDK requirement, database verification policy, no Sections, no invented Class Versions, no separate noncredit enrollment/gradebook architecture, no legacy compatibility layers, no QA-only API/flags, and instruction to continue independent work through blockers.

**Acceptance:** Fresh checkout installs and builds; runtime and lockfile are reproducible; root commands and package boundaries are documented; GitHub main is accessible; no business screen or product API has been built.

## 6. Work package B — Transfer database baseline

### B1. Select and verify the source

Inspect latest `new-db/main` and the current accepted candidate. For V0.4.7 the known paths include:

- `model-v0.4.7/logical-model.json`, associated decisions, deltas and validation evidence;
- `schema/v0.4.7.sql`, `schema/compile_schema.py`, verification tooling, database functions, triggers and RLS;
- `schema/scenarios/` and cumulative scenario/acceptance documentation;
- `coverage/legacy-catalog.json`, `coverage/LEGACY-COVERAGE-MATRIX.csv`, `coverage/CAPABILITY-COVERAGE.md`, `coverage/COVERAGE-GAPS.md`, `coverage/BUSINESS-VERB-COVERAGE.md`, and `coverage/RETIREMENT-REGISTER.md`.

Use the actual current version and complete dependency graph. Do not select files solely by these historical path names. Keep any preceding model versions, fixtures or supporting assets required by current checks; clearly distinguish historical candidates from the authoritative model. Capture source SHA, branch/tag, version, source CI links, file inventory and hashes. Regenerate SQL from the logical model and require a clean deterministic comparison. Independently apply SQL to a clean PostgreSQL instance at the verified Neon-compatible major version. Report actual catalog counts, extension requirements, constraints, indexes, triggers, functions and RLS coverage. Verify the catalog against the model, not just the README. Run all baseline scenario tests. Reconcile documentation discrepancies in the source authority before cutover.

Review authorization coverage table by table: tenant/organization/site-scoped, person-scoped, shared reference, internal-only or other explicit class. Sensitive and tenant-scoped records require demonstrated isolation and correct read/write permissions. A table count or enabled-RLS flag alone is not proof. Test with application-like non-owner credentials, including negative cross-tenant and revoked-access cases; avoid owner/BYPASSRLS false positives. The proposed app/API role must not own tables or bypass RLS. Inspect security-definer functions, role privileges and session/context handling under pooling. Preserve accepted grant/guardian/learner authority rules; do not invent broader access simply to make scenarios pass.

Required source acceptance before declaring the import locked: fresh matching schema/catalog check, target PostgreSQL compatibility, source CI evidence, required business scenario replay, and documented authorization readiness and commercial-model gaps. Escalate unresolved business or policy decisions to the owner/source workstream. While those remain open, the Becomuna engineering skeleton and provisional isolated DB experiments may proceed; no business API implementation against an unaccepted model.

### B2. Transfer complete foundation

After selection, import the exact accepted tree/subtree into `packages/database/` in a dedicated commit. An auditable copy of tracked files is sufficient; full source history may remain in `new-db`. Preserve licenses, comments, paths, verification scripts, dictionaries, coverage material, source references and reproducible generation. Exclude `.git`, caches, credentials, local dumps and unrelated experiments. Avoid copying old CAN OS schema or rows. Compare imported files to source hashes before adapting scripts; record every deliberate adaptation separately. Model and compiler remain authoritative; SQL is generated and checked, not independently hand-maintained.

Implement one initial baseline migration and an ordered append-only migration convention for subsequent changes. Use a tool compatible with the accepted SQL and PostgreSQL functions, constraints, extensions and RLS. Do not introduce an ORM schema that can independently evolve or automatically overwrite the canonical database. If a generated typed data-access layer is needed, derive it from the same accepted schema. Migration metadata is operational, not a second business model. Test fresh initialization, repeated deployment/no-op, error recovery and migration ordering; document forward-fix and backup/restore strategy without inventing destructive rollback automation.

### B3. Provision clean database environment

Use a new isolated Neon development database/project or branch appropriate to the rebuild, plus a disposable CI database at the same supported PostgreSQL major. Do not point setup at an existing CAN OS production database. Verify project, branch, database and role identifiers before any DDL. Prefer an empty database over copying old records; legacy records are synthetic and no legacy-record migration is required. Retain only approved reference/seed data and scenario fixtures, with synthetic fixtures confined to isolated test environments.

Separate migration/DDL credentials from least-privilege API runtime credentials and read-only verification access. Use direct connections for migrations where required, pooled runtime connections as supported, TLS and environment-specific credentials. Document explicit transaction/session context handling so pooled requests cannot inherit another user's access context. Do not run destructive reset commands against shared databases. Direct database mutations are permitted for schema migrations, reference seed setup and isolated database-only acceptance; after API implementation starts, execute business transactions through the real HTTP API/SDK and use database reads as evidence.

### B4. Document cutover and verification

Record the accepted source SHA and destination import SHA, schema version and hashes, target PostgreSQL versions, environment identifiers (no secrets), catalog comparison, scenario results, RLS policy coverage, migration results and source/target CI links. Make the ownership cutover explicit in `docs/setup/database-import.md`. Stop ongoing edits in `new-db` only after owner/source handoff; no changes lost between import and cutover. Future schema changes belong exclusively to Becomuna.

**Acceptance:** Exact accepted baseline installed and verified in isolated Neon and clean CI database; model/SQL/catalog aligned; coverage decisions supported by evidence; migration mechanism reproducible; no legacy business data transferred; one canonical database owner established. Any failed source gate is reported as blocked, not accepted.

## 7. Work package C — Establish Brentwood dependency

1. The owner will rename `design-system` to `brentwood`. After rename, resolve the new repository URL and confirm the same repository identity/history, default branch, package name and CI workflows. Update references in Becomuna; do not assume that the repository rename changes the npm package name. If the rename has not happened, use the existing authorized source for discovery and independent candidate verification; do not rename it yourself.
2. Follow `docs/APPLICATION-INTEGRATION.md` from the selected revision. Obtain the exact green `integration-candidate` artifact for `@becomuna/brentwood`, extract the inner `.tgz`, check `SHA256SUMS`, `provenance.json`, source-clean status, package name/version, exported entry points and npm integrity. Use source CI package and external-consumer evidence, not a floating Git branch, local source copy, unverified repack or failed-run diagnostic artifact. Do not assume source HEAD equals the approved artifact revision.
3. For bootstrap, accept an explicitly identified V1 alpha candidate only for independent package verification. Do not treat it as stable or a final integration lock. At the time of writing the source package is `@becomuna/brentwood@1.0.0-alpha.1`, marked `private: true`. A normal npm registry publish is not presently a valid assumption. Use a reproducibly available, access-controlled immutable tarball (e.g., private release asset or a deliberately retained artifact) and lock its exact bytes. A CI artifact that expires is not a durable dependency strategy. An alternative is a private package registry after owner-approved publication configuration and permissions. Avoid public distribution. Do not change the source manifest or remove `private` without approval. If a private registry is later selected, use exact version pins, scoped read-only access and lockfile integrity; do not store tokens in `.npmrc`.
4. Install in `apps/web` only. Choose React/React DOM versions satisfying the actual peer dependency; avoid duplicate runtime React. Verify ESM, TypeScript declarations, compiled CSS and catalog exports with a minimal external consumer. Example imports:

   ```tsx
   import '@becomuna/brentwood/styles.css';
   import { Button } from '@becomuna/brentwood';
   ```

   The package stylesheet is imported once. Fonts, tokens and components stay in the package. Do not duplicate Tailwind internals or create a parallel component library. Verify production build, package smoke, and independent browser rendering/reflow; use isolated fixtures, not pretend business transactions. The actual application ProductShell, routes and authorized data wiring are deferred to the screen phase; an isolated smoke fixture is not a product screen.
5. Record `docs/setup/brentwood-dependency.md`: repo URL/ID, commit, artifact ID and durable source, package version, SHA-256, npm integrity, CI status, peer runtime versions, installation and build evidence, known open visual/reporting issues, and lock/approval status. Require explicit dependency update and verification for every new version. Track reporting/intelligence acceptance independently; ensure the final design lock includes all intended product archetypes and dashboards, including historical rotating dashboard banner coverage if retained in the capability inventory.

**Acceptance:** Exact immutable Brentwood candidate installs from a fresh checkout in local and CI environments, with no source copied, and the smoke build passes. Stable V1 and whole-system lock are separate acceptance decisions. Do not declare them complete merely because package installation passes.

## 8. Work package D — Prepare the API engineering baseline (no business APIs)

Establish the smallest runnable HTTP foundation necessary to prove the selected stack, not a framework project that delays domain implementation. Create a host, typed configuration, dependency injection/composition where necessary, centralized request validation/error handling, correlation IDs and redacted structured logging. A process liveness and dependency readiness endpoint are permitted (`/health/live`, `/health/ready` are proposed); readiness should reflect actual required dependencies and return a non-success status when unavailable. No business data or secrets in health responses. No fabricated auth bypass, mock production identity, alternate RPC API, special QA endpoints or direct browser DB access.

Select one OpenAPI authoring/generation direction in an ADR: code-first with deterministic generated contract, or contract-first with implementation conformance. Do not independently hand-edit two sources of truth. Prefer an explicit versioned route namespace (proposed `/api/v1`), stable operation IDs, standard HTTP semantics, consistent error representation, UTC timestamps, documented pagination and typed validation. Record conventions now; detailed domain endpoints and business operations belong to the next directive. Provide a real OpenAPI validation command and SDK generation pipeline. Generate a minimal TypeScript client for the actual setup endpoint(s); verify it calls the real running host. Generated files must be reproducible, with CI detecting drift. Do not define placeholder operations for every database table.

Prepare an authorization ADR identifying how the accepted database identity, actor/context, organization/site/person scope, grants and RLS are mapped to runtime requests. Select an identity provider only after verifying the intended product identity requirements and existing constraints; do not assume that a demo account has special privileges. Define separation between identity, membership/role, active context and resource permission. Do not implement product identity endpoints yet. An actual business operation must authenticate, authorize and transact in the API, even when initiated by a demo account. Direct DB readback later is verification, not an alternative API.

Document planned server-side transactions, idempotency for applicable writes, optimistic concurrency where needed, consistent error mapping, audit evidence and reliable notification/job side effects. Avoid speculative infrastructure or premature microservices. Reserve worker/outbox execution for concrete business requirements; do not install parallel queues just for setup.

**Acceptance:** HTTP host boots, actual health/readiness results are verified, contract validates, generated SDK invokes the host, build and drift checks pass, dependency and authorization decisions are documented. No domain endpoints, business mutations or application route wiring have been implemented.

## 9. Work package E — Capability preservation scaffold

Create `docs/capabilities/README.md` and a machine-readable registry or CSV with stable capability IDs. This is a setup scaffold and initial source mapping, not a requirement to fully specify API operations before the next directive. Use the old CAN OS functional implementation, `new-db/coverage`, Brentwood's `PRODUCT-CAPABILITY-COVERAGE.md`, `BRENTWOOD-V1-INTEGRATION-CAPABILITY-MATRIX.md`, integration contract and reporting artifacts. Pin reference revisions; do not infer feature completion from a database table or Storybook story.

Minimum fields: capability ID, domain, capability/verb, actor(s), legacy evidence, new database model references, Brentwood pattern/coverage, API operation reference (initially pending), scenario evidence (initially pending), status, gap/decision, and source revision. Status vocabulary: identified, mapped, accepted, implemented, executed, verified, retired, blocked. A capability can be mapped without being implemented; verified requires actual relevant evidence. Capture intentional exclusions in a separate retirement register. Do not revive Sections, separate noncredit enrollment, or Class Versions merely because old source includes them. Maintain native Classes and support scored/graded noncredit learning. Tagging and formal organization/network relationships must follow the accepted database decisions; do not treat one as a replacement for another without evidence.

Seed domains from the following product inventory: identity/account/context; organizations, sites, networks, relationships and tagging; Launch Studio (Establish, Introduce, Prepare, Open); site branding and publishing; programs, offerings, registration, enrollment, admissions, capacity and waitlists; instructional Classes, sessions, scheduling, content, learning activity, assignments, submissions, assessments, gradebook, attendance, completion and credentials; teacher/student/guardian/registrar/facilitator workspaces; conferences and Classroom Connect; campaigns, audience, consent, messaging and notifications; marketplace/commerce, funding, sponsorship, benefits, billing, payments and partnerships; dashboards, geographic opportunity, national partnerships/funding and community impact. Include public/partner-branded web experiences as application capabilities outside Brentwood's package scope. Identify gaps and defer detailed API backlog construction to the API directive.

Reporting requirements are cross-cutting: preserve person/org/site/program/offering/deployment/geography context, evidence lineage and appropriate scope/disclosure. Reporting screens are not proof of metric availability; distinguish display patterns from persisted data and calculation contracts. Preserve the independent lifecycles of publication/enrollment availability and program/offerings. Do not collapse separate business concepts simply to reduce API counts.

**Acceptance:** Registry scaffold exists, primary source references are recorded, priority domains are seeded and explicit exclusions retained. Coverage is not declared complete before detailed reconciliation.

## 10. Work package F — CI, documentation and reproducibility

Configure required CI checks using the pinned runtime and a real database service. Keep ordinary local development and CI on the same commands. Recommended stages:

| Stage | Real evidence required |
|---|---|
| Install | `npm ci` from clean checkout; private dependency resolves without interactive login |
| Static checks | Lint, strict typecheck, package boundaries, build |
| Database | Regenerate/compare model SQL; apply baseline on clean target-major PostgreSQL; catalog compare, source scenarios, RLS/role isolation checks |
| Brentwood | Verify artifact integrity and provenance; compile external consumer; minimal browser smoke with imported stylesheet |
| Contract/SDK | Validate OpenAPI, regenerate SDK and compare tracked output, call live setup host |
| Integration | Start host with isolated DB; verify ready/not-ready behavior and clean shutdown |
| Evidence | Commit SHA, toolchain versions, test counts/results, source pins and links; no secrets |

Use ordinary automated checks rather than new QA-only infrastructure or route restrictions. Make failure output actionable; no blanket skips, retry-to-green patterns, or acceptance based on compilation alone. Distinguish database-only source scenarios from future API scenario executions. Require current main checks for readiness, not a green run from another SHA. Never run production migrations from arbitrary pull requests. For later deployment, establish approved environment separation, secret scope and migration ordering; do not publish a production app during setup. Do not overbuild deployment automation without a selected host. Document remaining deployment decisions.

Create a root README with prerequisites, fresh-clone steps, dependency access setup, commands, environment variable descriptions, migration rules and troubleshooting. Add ADRs for repository/ownership, database model/migration authority, runtime/hosting, Brentwood delivery, API contract/generation direction and authorization boundary. Each records context, decision, alternatives, consequences and status (proposed or accepted). Do not describe unapproved choices as owner-approved.

## 11. Setup readiness gates and execution order

Run independent work in parallel where possible, but preserve the required handoffs. The acceptance gates are cumulative and must not be bypassed.

| Gate | Evidence | Unlocks |
|---|---|---|
| S0 — Repo/engineering | Clean solution on main; pinned runtime and real build | Independent setup tasks |
| S1 — Database acceptance and transfer | Source acceptance, exact import, fresh Neon/CI verification, ownership cutover | Accepted database foundation |
| S2 — Brentwood integration | Immutable verified package, consumer smoke; owner/design acceptance status explicitly recorded | Accepted design dependency when whole-system lock is satisfied |
| S3 — API engineering baseline | Runnable host, contract/SDK pipeline, auth/transaction decisions, CI evidence | API implementation readiness evaluation |
| S4 — Setup handoff | All required gates passed, capability scaffold, source provenance and owner review items | Subsequent API Architecture and Implementation Directive |

A provisional setup candidate can exist while S1/S2 are blocked. The product API implementation phase begins only after the database and design foundations are accepted under the existing rebuild sequence, engineering baseline is green, and the next directive authorizes it. Do not build business APIs or wire screens merely because S0 or S3 passes. Do not wait idly for rename or source fixes when independent tasks can be completed.

## 12. Deliverables and execution report

Commit the setup directive at `docs/setup/SOLUTION-SETUP.md`. Maintain the following evidence documents in the new repository (combine only if content remains easy to locate):

- `docs/setup/database-import.md` — source selection, import manifest, checksums, catalog/RLS and scenario verification, environment, ownership cutover.
- `docs/setup/brentwood-dependency.md` — immutable candidate, artifact acquisition, runtime compatibility and consumer verification, design acceptance status.
- `docs/setup/engineering-baseline.md` — runtime and package boundaries, commands, CI, health/SDK results, environment and deployment decisions.
- `docs/setup/SETUP-READINESS.md` — S0–S4 status, evidence links, outstanding blockers and next actions.
- `docs/setup/source-lock.json` — machine-readable database and Brentwood source provenance; explicit pending/accepted status; no secrets. Include schema version, source SHA, import SHA, hashes, PG version, package version, artifact URI/ID, package SHA-256 and npm integrity as applicable; omit or mark null unverified values. Ensure a final import-commit SHA is recorded in a subsequent commit if needed to avoid self-referential hashes.
- Architecture ADRs, capability registry scaffold, working solution, root README, Copilot instructions and real CI workflows.

Final report must distinguish actual changes, locally executed checks, remote checks and unexecuted/planned checks. Include exact remote `main` SHA and commit links, database source and destination pins, Brentwood source and artifact pins, migration and scenario outcomes, actual RLS status, package-consumer evidence, host/SDK evidence, remaining gaps, approved deviations and owner decisions needed. If a task was blocked, record the specific failing command/result, impact, next action and responsible workstream. Avoid generic statements such as “ready” without proof.

## 13. Definition of done

- [ ] New private Becomuna repo initialized; main is the sole ongoing integration line.
- [ ] Clean checkout reproducibly installs, builds and passes real checks using pinned tooling.
- [ ] Accepted database baseline transferred with provenance; one canonical authoring authority established.
- [ ] Clean isolated Neon and CI database verified; model/SQL/catalog match and required scenarios pass; authorization acceptance evidenced.
- [ ] Brentwood exact immutable package independently installs, compiles and renders; final design acceptance status recorded and required lock completed.
- [ ] Minimal HTTP host, real health/readiness, canonical OpenAPI and generated SDK pipeline verified.
- [ ] Capability registry scaffold and retirement decisions documented.
- [ ] CI green on exact remote main; documentation and readiness evidence complete.
- [ ] No legacy business rows, parallel API, copied design components, QA bypass, business API implementation or product screen wiring introduced during setup.
- [ ] Any unresolved gates clearly marked; owner receives precise decisions required before API implementation.

**Stop boundary:** When setup is complete, report the verified foundation and hand off to the separate Becomuna API Architecture and Implementation Directive. Do not autonomously expand into product APIs or screens. The next phase will implement complete business capabilities through canonical HTTP and generated SDK, with before/after database readback, actual responses and tenant isolation as evidence.
