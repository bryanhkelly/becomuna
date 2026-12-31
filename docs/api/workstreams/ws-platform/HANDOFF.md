# WS-PLATFORM integration handoff

Status: internal file consumers and bounded maintenance merged; primary
migrations through 0022 only. Live provider acceptance is not claimed.

## Integration evidence

- PR #17 merged at `00d5cae` after verification run 47344322234 passed.
- Canonical migration `0020-file-platform` applied to primary
  `becomuna_v1` on December 4, 2026, at 13:34:12 UTC.
- Independent readback matched all 20 manifest entries and the isolated
  file-platform catalog: two tables, 17 affected function definitions,
  seven enabled security triggers and restricted application privileges.
- The artifact SHA-256 is
  `8f0b20ac12ef35b497a0bf1833db7367dcd3fc483560c8031c0b59867fcc76b4`.
- Application and generated OpenAPI/SDK contain 12 canonical file operations.
  Authenticated learning journeys passed with controlled storage and scanner
  providers, including persisted assignment and submission attachment readback.
- PR #24 merged at `455e917` after verification run 47349229505 passed.
- Migration `0021-curriculum-file-delivery` applied to primary at
  14:04:11 UTC on December 4, 2026. All 21 manifest ledger rows match;
  the new authorization function definition and execution grants match the
  isolated Neon branch. Artifact SHA-256:
  `6a08e8a161cb7be5356a8efaf3e8be5a9f950429d25c45092185c380fed43245`.
- The authenticated institutional evidence and curriculum upload, publication,
  adoption and download journeys passed. The 13th file operation authorizes
  enrolled learners against the exact activity, manifest, rights and withdrawal.
- PR #27 merged at `d3ad1f5` after verify 47352130831 passed; migration
  `0022-versioned-site-media` applied to primary at 14:21:13 UTC.
- PR #29 merged at `d7fe341` after verify 47354519763 passed; post-merge
  verify 47355107786 passed. The existing public and preview resolvers deliver
  exact version-pinned images through the shared private storage signer.
- PR #31 merged at `371783b` after verify 47356417725 passed, including the
  composed SDK upload, dedicated worker connection, controlled DELETE/HEAD,
  persisted confirmation and repeat-pass checks. Post-merge verify 47392630434
  was running when recorded.
- Isolated ledger 24/24 and primary ledger 22/22 match the manifest. Primary
  0023 and 0024 require separate owner authorization. Next unused ID: 0025.
  Preserve all applied artifacts.

## Runtime composition

The canonical createApp registers file routes even when R2 is not
configured, keeping the contract deterministic. Missing storage and
scanner capabilities fail closed.

The file module exposes loadFileStorage with R2_ACCOUNT_ID, R2_BUCKET,
R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_NAMESPACE and optional
R2_SESSION_TOKEN. Provision approved deployment secrets and inject an
approved scanner. Never log credentials or signed URLs. Verify real
conditional PUT, object immutability, digest-bound scanning and download
before production activation. Do not substitute synthetic clearance.

The approved scanner is ClamAV through clamd (2026-12-20,
`modules/files/clamav-scanner.ts`): set FILE_SCANNER_PROVIDER=clamav and
CLAMAV_HOST, with optional CLAMAV_PORT (3310), CLAMAV_TIMEOUT_MS (120000) and
CLAMAV_TLS=1 for a clamd behind a TLS proxy. It reads the object through a
short-lived signed GET, hashes it while streaming it to clamd's INSTREAM
command, and answers clean only when clamd says OK and the size and SHA-256
match the declaration; an infected, errored or mismatched object is never
activated, and an unreachable clamd fails closed. Without these settings
activation answers 503 as before. clamd's StreamMaxLength must allow 100 MiB,
and its signatures must be kept current (freshclam). A clamd on a private
network next to the API is the intended deployment; it is not yet provisioned.
`FILE_SCANNER_SKIP=1` accepts files unscanned and records them so, by the
product owner's decision of 2026-12-31. Settings for both services are in
[runtime configuration](../../foundation/RUNTIME-CONFIGURATION.md#file-scanner).

## Remaining external and consumer dependencies

No live R2 write, live scanner clearance or live maintenance worker execution
was verified. The dedicated maintenance capability and bounded one-pass worker
are implemented and verified with disposable PostgreSQL and controlled provider
responses. The worker command is `npm run files:reconcile -w @becomuna/api`
after API build, using a separately provisioned maintenance runtime identity,
explicit database target, scoped storage credentials and enable flag. Keep it
disabled until the owner approves retention, legal holds and deployment policy.
The existing 24-hour threshold and 15-minute claim lease are preserved; verified
and activated files are excluded. Activated asset deletion and late-in-flight
upload reconciliation remain outside this verified scope. Legacy catalog asset
registrations are not verified private uploads. Ordinary API sessions cannot
claim or confirm cleanup.

See CONSUMER-CONTRACTS.md and the component registry for the verified
scope and remaining boundaries. Do not claim production provider
acceptance from migration or controlled-provider evidence alone.
