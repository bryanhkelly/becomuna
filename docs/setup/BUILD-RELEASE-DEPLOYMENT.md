# Build, release and deployment standard

Clone the repository and check out the intended commit. Use the exact Node,
npm and Python versions in package.json and .python-version. Run
`npm run init`, then `npm ci` at the repository root. For web-only
environments use `npm run doctor`. Keep credentials outside Git.

## Build and verify

- `npm run build` and `npm run build:web` use the same dependency-aware build.
- `npm run build:api` builds only the API.
- The web prebuild checks canonical contracts, SDK and Brentwood.
- `npm run release:verify` runs local quality gates and artifact checks.
- CI also exercises database and authenticated integration acceptance against
  disposable PostgreSQL 18, never production.
- The release manifest records source revision, cleanliness and SHA-256
  digests of the lockfile, contract and emitted assets. CI uploads the
  verified artifact under its revision.
- `npm run release:bundle` fails when the compressed build exceeds a limit in
  `scripts/bundle-budget.mjs`: the first download, or what one lazy part adds.

## Provider settings

| Setting           | Netlify           | Cloudflare                         |
| ----------------- | ----------------- | ---------------------------------- |
| Base directory    | Repository root   | Repository root                    |
| Package directory | apps/web          | Not applicable                     |
| Build             | npm run build:web | npm run build:web                  |
| Publish/deploy    | apps/web/dist     | cd apps/web && npx wrangler deploy |
| Production branch | main              | main                               |

The web Worker (`apps/web/worker`) forwards the pages of published websites to
the API named by `API_ORIGIN` in `apps/web/wrangler.jsonc`. Keep it the same as
VITE_API_BASE_URL; `netlify.toml` names it too.

Confirm the Netlify package directory and Cloudflare dashboard settings.
The Worker name must match the existing project. Set VITE_API_BASE_URL to
the intended HTTPS API endpoint; never put secrets in VITE_ variables.
The production build refuses to run when VITE_API_BASE_URL is missing or is
not an absolute HTTP(S) URL, so an unbound artifact is never emitted; set it
for local `npm run check` and `npm run build` as well.
Set VITE_APP_ORIGIN to the application's own HTTPS origin before sites connect
their own domains.
Preview and staging must use isolated APIs and databases. Build jobs must
not have production database migration credentials.

## Deployment acceptance and recovery

Run `npm run deploy:verify -- https://WEB_HOST COMMIT_SHA https://API_HOST`
after publishing. This checks the live revision, SPA fallback, JS/CSS hashes, API readiness
and the account-recovery CORS preflight from the exact deployed web origin.
The API reports the commit it was built from on `GET /api/v1/health/live`
(`revision`, from `BECOMUNA_REVISION` or Render's `RENDER_GIT_COMMIT`), and
the check fails when that differs from `COMMIT_SHA`. Record the verified API
revision as `deployedApi` in the development state.
Set `CORS_ORIGINS` on the API to the approved browser origins (scheme and
host, including a non-default port if needed), without paths or trailing
slashes. Preserve existing authorized origins; do not allow arbitrary origins.

Set `PUBLIC_APP_ORIGIN` on the API to the bare HTTPS origin of the Becomuna
web application (for example `https://app.example.org`). Published composition
websites then show live open-registration offerings on their bound Programs
page, linking to `/discover/{deploymentId}` there. Unset, published sites embed
no offerings and the public website page lists them below the site instead.
Draft preview and saved preview bind those offerings from the site even when
`PUBLIC_APP_ORIGIN` is unset and before a hostname is published, so the editor
sees the Programs page. Preview offer links then use
`https://preview.becomuna.invalid` until the published origin is set.

Renderer 1.26.0 (pinned since 2027-01-02; 1.25.0 from 2026-12-30, 1.23.0 from 2026-12-27, 1.22.0 earlier that day, 1.21.0 and 1.20.0 from 2026-12-26, 1.17.0 from 2026-12-21, 1.16.0 before) changed the composition renderer identity again, and migration 0324 trusts its release. Reinstall every
installed `becomuna-website-pack/v2` design pack (`node
scripts/website-template-install.mjs --bundle`, then the governed install job);
until then their websites fail closed with "pinned website renderer or revision
is unavailable". Recompile website revisions from the brief to add the bound
Programs page.

Before accepting password recovery or email-code sign-in in production,
confirm the coordinated native email challenge migration is applied and the
API has `AUTH_EMAIL_FROM` (a verified sender), `RESEND_API_KEY` and
`AUTH_EMAIL_CODE_SECRET` (at least 32 characters) in its server
environment; a partial configuration leaves email codes off and logs
"Email sign-in codes are off" with what is missing. Validate actual delivery
and redemption with an approved account. The read-only deployment check
never requests a code, so it does not prove mail delivery or replace
authenticated browser acceptance.
Online video for every organization needs only `LIVEKIT_URL`, `LIVEKIT_API_KEY`
and `LIVEKIT_API_SECRET`; meeting recording also needs the four `RECORDING_R2_*`
settings. See [online video](../api/foundation/RUNTIME-CONFIGURATION.md#online-video).

Restore a previously verified compatible artifact if acceptance fails;
never automatically reverse database migrations.

CI artifact upload does not configure provider credentials or disable
provider-triggered builds. Before enabling artifact promotion, configure
protected environments, pinned deployment tooling, production approval,
deployment serialization and rollback permissions. Verify environment-specific
configuration before sharing an artifact across providers.

### Watching the API

Every five minutes, and when it stops, the API logs `Request summary.` with the number of requests, refusals (4xx) and failures (5xx), the most requests seen waiting for a database connection, and the ten routes that failed most or were slowest. It names route patterns only, never people, organizations or addresses. Alert on `failed` above zero for two summaries in a row, and on `mostWaiting` staying above zero: the connection pool is then too small or a query is slow. `database_connection_lost` means the database dropped a connection; one request failed and the API carried on.

`LEDGER_DATABASE_URL=... npm run db:ledger` compares a database's applied migrations and checksums with this checkout. It only reads, and shows the host and database but never the login.

## Production platform owner readiness

Before declaring a first production deployment administratively ready, the
authorized database owner must verify that a real platform operator is
provisioned for the intended platform organization, has accepted the role
through the canonical API, and has an active authenticated account. Do not run
synthetic bootstrap scripts or use reserved synthetic personas in production.

Use the [APP-00 production owner onboarding contract](../application/APP-00-AUTHENTICATION-CONTRACT.md)
for activation and authorization acceptance criteria. Missing owner
provisioning is a release blocker, not a reason to relax access controls.
Record the approval, target environment, role scope and acceptance outcome
without recording access or invitation codes.

For read-only database readiness verification, use the existing owner connection
and run `node scripts/check-platform-owner.mjs` with the expected database,
platform organization UUID, and owner email as its three arguments. The
connection is supplied via `MIGRATION_DATABASE_URL`, never in command-line
arguments. The script exits nonzero if any required native account or role
state is missing. It does not create accounts, grants, or invitations and
cannot substitute for authenticated live API acceptance.

### Production owner enrollment

The first platform administrator is a separately approved operational change,
not an application self-registration or a migration that grants a person
privileges. (Public site sign-up at `/site/new` makes a person administrator
only of the new organization it creates; it never grants platform roles. It
needs account email delivery configured, as email-code sign-in does.) The owner must independently verify the intended recipient and
mailbox, the approval record, and the exact production database. Maintain
evidence of this approval in the owner's private change-management system.

Run the read-only preflight `npm run auth:owner:preflight` from the approved
revision with the intended database name, platform organization UUID and owner
email as arguments. Use the authorized owner connection in
`MIGRATION_DATABASE_URL`. Set `BECOMUNA_OWNER_DB_HOST` and
`BECOMUNA_OWNER_DB_ROLE` to the independently confirmed direct database host
and database owner principal. The preflight checks the owner, TLS, migration
ledger, role catalog, platform scope and first-owner eligibility. It neither
creates identities nor issues invitation codes.

A database owner with the separately approved operational provisioning
capability must perform the actual account and invitation creation. Do not
execute synthetic scripts against production, reuse a reserved persona,
manually activate an unverified identity, or infer approval from possession of
an email address. Keep invitation delivery private and complete the ordinary
native invitation and role acceptance lifecycle. If provisioning is not
authorized in the current execution environment, stop and escalate to the
authorized owner rather than routing around the restriction.

## Cross-repository integration check

Before restarting implementation agents, promoting Brentwood or Website
Templates, or recording a four-repository checkpoint, fetch `origin/main` in
sibling checkouts and run:

```sh
npm run ecosystem:check -- --brentwood ../brentwood --website-templates ../website-templates --shcu ../shcu
```

It is read-only. It checks:

- the vendored Brentwood archive against its provenance and approved baseline, and that its source revision is on Brentwood main (it reports how far main is ahead);
- the served website renderer bundle bytes, and that its source revision is on Website Templates main;
- that the database install trust (`ws06_trusted_template_release`) names exactly the served renderer release;
- that SHCU's render rehearsal targets the served renderer, and that the SHCU website and brand drafts render in every served pack, naming the pages that block rendering.

Add `--database-url URL` to compare a migration ledger with the manifest in one
read-only transaction (exact prefix, pending versions); add `--json FILE` for
evidence. API and SDK drift stay with `npm run sdk:prepare`. Brentwood budgets
and visual approval stay with Brentwood CI. The check fails on any mismatch;
record failures as blockers and never weaken it.

## Performance and dependency security

Run `npm run release:bundle` after the web build to measure the gzip size of
initial JavaScript and every emitted JavaScript/CSS chunk. The initial
measurement follows static dependencies and excludes lazy route imports.
CI records the report. The proposed budgets (250 KB initial JavaScript,
150 KB per route chunk) are observational until an accepted baseline exists.
Run `npm run security:audit` to check production dependencies at high severity.
Registry access is required; investigate findings before promoting releases.

## Check levels

GitHub checks each revision at one of four levels. Jobs run side by side, and `verify` passes only when every job of the level passed.

| Level       | What runs                                                                                |
| ----------- | ---------------------------------------------------------------------------------------- |
| `none`      | Nothing                                                                                  |
| `quick`     | Rules, builds, formatting, lint, types and unit tests                                    |
| `standard`  | `quick`, every API workflow and the browser regression                                   |
| `extensive` | `standard`, database scenarios, migration upgrades, the public website renderer and PDFs |

**Since 2027-01-02 a push is checked at `none` unless its commit asks for more.** The owner set this while integrations are tested with small fixes; `CHECK_DEFAULT` in `ci.yml` holds it. Whoever pushes runs the checks that fit the change first.

Without that default the changed files choose the level: only Markdown is `quick`; the database, the API foundation, the website renderer, dependencies and the checks themselves are `extensive`; anything else is `standard`. The owner may choose another with a line such as `Checks: quick` in the newest commit message, or by running the workflow by hand. A pull request cannot lower its own. `scripts/check-level.mjs` decides and the run's summary says why.

A lower level leaves what it skips unproven, and the next revision is measured only from that one. Run `extensive` by hand on main after releasing at `none` or `quick`.

## Clean contract and SDK verification

Install exact dependencies at the root. When canonical routes or schemas change, build the API, generate OpenAPI with `npm run contracts:generate`, run `npm run sdk:generate`, then `npm run build -w @becomuna/sdk`. Run `npm run contracts:check` and `npm run sdk:check` to verify drift. Build the SDK before linting or typechecking consumers, especially after cleaning compiled output. Use the dependency-aware `npm run build:web` path, not direct Vite invocation for acceptance.

`npm run sdk:prepare` runs that dependency chain in order: build the API, verify the OpenAPI contract against registered routes, verify the generated SDK against the contract, then build SDK declarations. The root `check` command and the web prebuild both start with it, so documentation, lint, formatting and consumer types never run against a stale or drifted SDK. Regeneration is still explicit when canonical routes change. Do not suppress drift or lint failures.

Run canonical integration and browser suites against disposable PostgreSQL 18 using the synthetic fixtures and configuration in `.github/workflows/ci.yml`. Browser acceptance requires `BECOMUNA_DISPOSABLE=1` and the approved local disposable `MIGRATION_DATABASE_URL`. Never use primary credentials. Local checks do not substitute for the exact-revision `verify` check.
