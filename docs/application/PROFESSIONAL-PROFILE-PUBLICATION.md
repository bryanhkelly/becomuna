# Professional identity and featured people

Status: canonical migration `0048-professional-profile-publication` prepared following isolated PostgreSQL 18 command and publication scenario acceptance. Primary application and full repository CI remain separate gates.
This is a single shared professional presentation capability, not a second
identity, personnel, qualification, curriculum, or website CMS.

The forward migration in `packages/database/schema/forward/0048-professional-profile-publication.sql`
introduces immutable person-owned presentation versions and the restricted
self-service save/read commands. It references existing canonical persons,
consent scopes, consents, and website revisions. No existing numbered migration
is changed. The accompanying SQL scenario exercises authenticated self-service save/read,
replay, stale-write rejection, pinned publication, cross-organization denial,
malformed inputs, direct injection, runtime privileges, and revocation. The
existing database scenario runner exercises the migrated schema on its disposable test database. The isolated command/projection scenario passed on PostgreSQL 18; the primary database was not changed.

## First vertical slice and integration boundary

- Save a self-owned version using the command actor, an idempotent version
  identity, and an expected head. Editing a biography does not confer a staff
  role or verify qualifications.
- Website content stores ordered `featuredProfileSelections` referencing
  immutable profile versions and exact site-scoped publication consent. A separate
  immutable release binds a specific canonical consent decision to exactly one
  profile version and website. The subject must authorize the release in self
  context using an explicit professional-profile publication grant. The grant
  and immutable release are atomic; a dedicated consent purpose avoids
  overwriting or repurposing other website, enrollment or story permissions.
  Withdrawal appends a new canonical consent decision and invalidates the
  previous release. Same-key replay returns the original receipt, not new
  permission. A replacement uses the expected current decision and explicitly
  supersedes that site's earlier release. Website managers can list only
  current, released versions. The first slice supports one current release
  per person and site, rather than independent releases to multiple websites
  at a single site.
  `featuredPeople` is a derived, allowlisted public projection only. The
  existing website draft/approval/publication lifecycle stays authoritative.
- Existing website story disclosure is preserved. Public and preview reads
  omit the internal references and re-evaluate consent on each read.
- Portraits are intentionally not in this slice. Existing activated media
  and media releases must both be checked before signing or rendering a
  professional portrait, including after rights withdrawal. Do not use a
  general website image list to bypass this check.

The v1 consent screen must disclose that the selected immutable name, title,
biography and expertise may be displayed on the named public website until
withdrawn; published copies already viewed by others cannot be recalled.
The server must present the exact profile version and destination before
requesting acceptance. No prechecked grant and no implicit consent from
employment or program enrollment.

## Shared presentation composition

The Becomuna web workspace now contains `FeaturedPeople`, composed from the
already vendored Brentwood `WorkspacePanel`, `Grid`, `Surface`, `PersonMark`,
`Stack`, `Inline` and `Typography` exports. It supports the approved public
name, title, contextual role, biography and expertise, preserving order and
omitting an empty collection. The parser rejects internal references,
unknown roles, unapproved photo URLs and malformed or excessive entries.
There is no new Brentwood export, package pin, parallel component system or
private-profile fallback. The public and bearer-preview website renderer now consumes the canonical
server projection through the same component. Internal staff history and raw
draft content must not be passed into this renderer. The database migration
removes raw selection references and synthesizes the approved public people;
the Launch service also removes selection references as defense in depth.

## Integration gate

The canonical model, compiler output, forward migration, ledger wrapper and manifest are reconciled. Full fresh/upgrade catalog and API acceptance remain required. Do not apply to primary without
owner-authorized migration. Test real authenticated commands, self-context
denial, same-key replay, changed payload, competing expected heads, website
draft/approval/publication, independent persisted readback and withdrawal.

After that gate, expose the restricted commands in the existing identity or
organization module through canonical HTTP routes and regenerate OpenAPI and
SDK. Use the same professional profile editor for teacher, instructor,
facilitator and other professional self experiences. Add approved contributor
selection to institutional program and offering-version management, preserving
the native Class and actual teacher assignments. Guest speakers and external
contributors without logins require a separately authorized delegated capture
and consent flow, not fabricated accounts or teacher assignments.

Launch Studio should select authorized pinned profiles from the same catalog,
not require copying biographies. Use the same projection and Brentwood
components for program, class, event, institutional leadership, websites and
marketing; context roles and order do not imply operational access.
Credential claims must distinguish self-reported descriptions from verified
professional qualifications. Cross-institution reuse requires explicit
publication authorization. Do not advertise these remaining capabilities as
implemented until the corresponding scenario and UI are verified.

## HTTP integration status

Identity and Launch repository adapters, domain services and route definitions
are registered for self read, version save, explicit grant, withdrawal and
website-scoped released-profile discovery. The canonical OpenAPI and SDK
generators completed on isolated generation run 47515443592; their exact
outputs were checksum-verified and integrated with route registration.
The personal profile editor and Launch website contributor selector use the
generated SDK. The consent grant and withdrawal UI still require a
server-projected destination and current-consent readback; the program-level
contributor contract and approved portrait workflow remain outstanding.
