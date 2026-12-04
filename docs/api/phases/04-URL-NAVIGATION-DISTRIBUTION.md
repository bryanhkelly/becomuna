# Phase 04 — URL, navigation and distribution alignment

Status: implementation started; acceptance open. One integration owner for
URL identity, destinations, resolution, reconciliation, Go Links and sharing.
This is a retained capability closure, not a new application or screen phase.

## Reconciliation and ownership

CAN OS main at e8a513c implemented the 22-character reversible UUID codec in
`src/domain/opaque-url-id.ts`, friendly site routes in
`src/domain/friendly-site-urls.ts`, typed destinations in
`src/domain/url-destinations.ts` and scoped site resolution in
`src/modules/sites/site-route-resolver.server.ts`. Preserve these semantics
without restoring Section-based navigation.

The first candidate restores the strict, browser-safe codec as a canonical SDK
export, with standard base64url equivalence, roundtrip and rejection tests.
UUID storage, generated API paths and authorization are unchanged. Do not add
a database mapping for compact IDs. Existing raw UUID inputs may decode, but
generated human-facing resource links must use the compact representation.

The existing WS-06 owner functions in
`packages/database/schema/forward/0015-ws06-launch.sql` bind Go Links to a
website, scope, code, relative destination, state and expiry. Public resolution
requires active publication. Keep this behavior for website destinations; do
not impose it on all other managed destinations. Preserve existing operation
IDs and verify backward compatibility before any coordinated contract changes.

The external resource/virtual meeting candidate PR #41 (migration 0032) is an
existing dependency, not a second implementation to recreate. Review its
provider identity, version, grant and calendar association contracts before
extending external URL reconciliation. Coordinate serially after preceding
campaign worker migrations. No new migration number is reserved by this slice.

## Retained capability gates

| Area                    | Required evidence                                                                                                                                                                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| URL identity            | Strict canonical encoding, decoding, no alias acceptance; actual typed consumer; no database identity changes.                                                                                                                                   |
| Friendly routing        | Review existing organization/operation/site naming fields and uniqueness; scoped resolution, collision/rename policy; no unauthorized directory enumeration.                                                                                     |
| Typed destinations      | Explicit resource kind and identity, audience, publication and access policy; canonical builder used by actual consumers; no arbitrary paths, redirect chains or credentials.                                                                    |
| External reconciliation | Recognize trusted provider patterns with strict parsing; separate identity from secret access material; no unrestricted fetching, SSRF, or fabricated metadata; use PR #41 owner contracts.                                                      |
| Go Links                | One managed-link owner and namespace; site/organization/platform authority; typed destination discovery and validation; create/list/detail/search/pagination; named links; schedule/pause/resume/expiry/revoke; idempotency and conflict checks. |
| Distribution            | Canonical sharing URL, QR encoding, channel and campaign/engagement-version association; browser redirect with safe target; no bearer authority from a link.                                                                                     |
| Operational evidence    | Anonymous open/resolution outcomes with scoped attribution, time and lifecycle; minimize personal data; distinguish visits from unique users, enrollment or delivery. No WS-09 dashboards.                                                       |
| Acceptance              | Canonical HTTP/SDK journeys, denied cross-tenant and same-tenant unrelated actors, withdrawn/expired targets, replay/races, independent database readback, migration equivalence, isolated Neon and exact-main CI.                               |

## Resource and meeting handoff

One consolidated implementation owner now controls both PR #41 and PR #42.
The resource recognizer and link-only meeting provider already exist on main
in `apps/api/src/foundation/resource-resolution.ts` and
`apps/api/src/foundation/meeting-provider.ts`. Extend these instead of creating
another recognizer. See [resource and meeting alignment](04-RESOURCE-MEETING-ALIGNMENT.md)
for the existing domain constraints.

PR #38 merged at 2b17dad. PR #41 was reconciled against that exact baseline
at cb2685f without altering its five database artifacts; all three predecessor
model/schema/manifest blobs matched byte-for-byte. Migration 0032 still
requires compiler, upgrade/catalog, authorization and HTTP/SDK acceptance.
Recognition is not metadata retrieval or authorization to launch.

Retain the Connect, Facilitate and Host classroom scenarios. Use the existing
Class, Session, calendar event, delivery run, devices and attendance decisions.
Support one authorized reusable meeting serving multiple local events.
Review mixed delivery modes, remote facilitator/instructor responsibility,
version-pinned external resource publication and authenticated provider
observations before altering existing constraints. Provider observations must
not automatically become official attendance, grades or verified study time.
Recordings require consent and retention policy. Preserve provider-specific
capability limits; do not activate native media or live credentials merely
to satisfy a foundation gate.

## Database reconciliation before migration

Inspect canonical logical model, compiled schema, grants and current migration
ledger for organizations, operations, sites, website_go_links, publications,
program deployments, Classes, calendar events, campaigns, engagement versions
and existing audit/event mechanisms. Establish real owner and foreign key
lineage per destination; do not introduce an unconstrained polymorphic target.
Select a single lifecycle and namespace without duplicating legacy website
links. Reuse existing commands and event ownership wherever suitable. Prove
global code collisions and safe resolution, including revocation and withdrawal.
Retain applied artifacts; forward-only changes after serial predecessor merges.
Primary database remains unchanged until separately approved.

## Scope boundaries

No application screens, Brentwood changes, reporting calculations, provider
activation, live conferencing, arbitrary external scraping or new scheduling
system. Use existing module/public composition boundaries. Register owners,
real consumers and tests in the component registry as each component activates.
Do not close Phase 04 until the retained capability gates and integrated
regression are satisfied. A helper export or draft migration alone is not
functional acceptance.
