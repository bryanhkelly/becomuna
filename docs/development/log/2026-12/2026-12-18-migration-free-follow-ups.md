# December 18, 2026 — Migration-free follow-ups: state check, names, unsubscribe and Go Links

The product owner asked for a batch of follow-ups that need no database modification. Written on main `21da6949` and merged with main `329f2c9b` (0134 curriculum supplier payouts). This slice adds a state consistency check, settles three open pull requests, shows names instead of ids in two staff screens, adds one-click unsubscribe headers, and adds a Go Links administration screen. No migration was written, allocated or applied.

## Meaningful changes

- **State consistency check.** `npm run docs:check` now compares migration claims in `docs/development/STATE.json` with the migration manifest and `PRIMARY-MIGRATION-SEQUENCE.md` (`validateStateMigrations` in `scripts/check-docs.mjs`):
  - a stated next id must equal the manifest's last id plus one;
  - ids said to be "not applied to primary" must be past the last applied id;
  - ids said to be "applied to primary" must not be past it.
  - Ranges written "X to Y" or "X through Y" are expanded. Against main's previous state the check reports both the 0130 contradiction and the stale next id.
- **Open pull requests.**
  - #254 (migration-free learning quick wins) is merged. Its notification link conflict was resolved by keeping both changes.
  - #255 (readiness logging, account email settles on shutdown) is merged.
  - #253 is superseded. Its 0119 to 0123 application log is kept and linked from the 0123 entry in the primary migration sequence.
- **Names instead of ids.** `usePersonNames` (`apps/web/src/lib/person-names.ts`) reads the organization's people directory into a name map. Attendance and the registrar show "given family" names and fall back to the id.
- **One-click unsubscribe (RFC 8058).**
  - Campaign mail carries `List-Unsubscribe: <api>/api/v1/public/campaign-unsubscribes/{token}` and `List-Unsubscribe-Post: List-Unsubscribe=One-Click` when `BECOMUNA_API_ORIGIN` is set; otherwise it keeps the web link only.
  - The unsubscribe route accepts form-encoded and multipart POST bodies (ignored, 1 KiB limit), as mail providers send them.
  - Optional notification email carries `List-Unsubscribe` pointing to the notification settings page.
  - The OpenAPI document and SDK were regenerated; the change is a reorder only.
- **Go Links administration** at `/organizations/:organizationId/go-links`, reached from institutional settings ("Manage Go Links"):
  - lists the organization's links with search, target, state and open window;
  - pauses, resumes and revokes links through the existing transitions operation;
  - creates a link to a site or a class, with code validation matching the API's rule.
  - The browser regression adds `go-link-create-pause-readback`: create, read back through the API, pause, read back again.
- **Merge repairs from main** (main `02b31581`):
  - `organization-journeys.test.ts` (0136 family calendar): the adult case updated `person_operation_profiles` for a learner who has no profile row in that operation, so nothing changed and the guardian still saw the due date (expected 0, got 1). The test now inserts or updates the profile for the learner's class operation. The product rule is unchanged.
  - The state check now also counts an `**Allocated:**` register entry that states "Applied to primary" as applied, and 0135 to 0137 are relabelled "Allocated and applied" to match the register's convention and main's state.
- **Development environment.** The cloud environment now allows `apt.postgresql.org`, so sessions can run PostgreSQL 18 locally, matching CI.

## Verification

- `npm run docs:check`, `npm run docs:test`, lint, format, typecheck, `architecture:check` and `brentwood:check` pass.
- API unit tests: 347 pass after merging main. Web unit tests: 244 pass.
- Local disposable PostgreSQL 18, `BECOMUNA_DISPOSABLE=1`: `communications-journeys.test.ts` passes, including one-click POSTs with both content types; `instruction-delivery.test.ts` passes.
- The browser regression passes locally on PostgreSQL 18 (10 personas, 51 destinations, 168 persona-route checks, including `go-link-create-pause-readback`). CI is the acceptance check for this revision.

## Remaining work

- Production one-click unsubscribe needs `BECOMUNA_API_ORIGIN` set on the dispatch worker.
- Deploying current main needed 0131 to 0134 on primary first, because readiness checks every manifest migration; that is now done ([primary application](2026-12-18-primary-0131-0134.md)).
- Fresh cloud containers do not install PostgreSQL 18 unless the environment gets a setup script.

## References

- [Development state](../../STATE.json)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md)
- [Communications work record](../../work/COMMUNICATIONS.md)
