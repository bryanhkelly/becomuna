# WS-PLATFORM integration handoff

Status: integrated and database-migrated. Live provider acceptance is not
claimed.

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
- The next unused migration number is 0021. Preserve all applied artifacts.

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

## Remaining external and consumer dependencies

No live R2 write, live scanner clearance or maintenance worker execution
was verified. Retention and legal hold policy, activated asset deletion,
late-in-flight upload reconciliation, dedicated maintenance authority and
approved worker composition remain unresolved. Curriculum assets,
institutional evidence and brand assets require independent canonical
consumer acceptance. Keep maintenance functions unavailable to ordinary
application sessions until dedicated authority is approved.

See CONSUMER-CONTRACTS.md and the component registry for the verified
scope and remaining boundaries. Do not claim production provider
acceptance from migration or controlled-provider evidence alone.
