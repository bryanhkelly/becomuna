# WS-PLATFORM integration handoff

Status: incomplete. Source candidate in PR #17; no production activation or
migration acceptance is claimed.

## Integration prerequisites

- Main migration manifest ends at 0019-funding-index-alignment. The next
  unused number is 0020 as inspected, not an allocation.
- WS-00 must reconcile the new file_upload_intents and
  assignment_revision_assets tables with the canonical logical model,
  security policies, forward migration and migration-equivalence tests.
- Integrate the candidate SQL in this directory as a reviewed forward
  migration, not a second schema. Run actual PostgreSQL acceptance, including
  all consumer commands and independent persisted readback.
- The learning repository now calls submit_assignment_with_files. Deploying
  this source without its database command would break existing submissions.
  Integrate the schema and API together.
- The original register_content_asset path must not claim the new controlled
  storage keys; coordinate with the Programs owner.
- Teacher uploads now accept assignmentRevisionId, exclusive of recipientId,
  and bind to the authorized current draft assignment. The SQL and fixture
  changes still require real staff-only PostgreSQL/HTTP/SDK acceptance.

## Runtime composition

The canonical createApp must register registerFileUploadRoutes even when
R2 is not configured. This makes the OpenAPI generator deterministic.
Pass the validated private storage adapter or undefined and an approved
scanner or undefined. The provider is optional for schema generation; no
synthetic successful provider is substituted. Missing storage and scanning
capabilities must remain visible as unavailable.

The file module exposes loadFileStorage with R2_ACCOUNT_ID, R2_BUCKET,
R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_NAMESPACE and optional
R2_SESSION_TOKEN. Integrate these with the existing Config boundary and
deployment secret provisioning. Never log values, signed URLs or scan
credentials. Test actual provider conditional PUT and object immutability
before enabling activation. Do not automatically use legacy credentials.

After route registration, run the canonical contracts:generate and
sdk:generate commands and review the exact changes. Update operation
ownership/authorization metadata and the component registry; leave
PLAT-03 incomplete until acceptance.

## Acceptance and dependencies

Prior run 47334442416 passed lint, formatting, typecheck, API compilation
and existing database gates but failed OpenAPI drift. This did not exercise
the unallocated SQL. Later run 47335322374 failed formatting in a file
storage fixture, now corrected in source. Latest configuration and
fixture changes require exact-head verification.

No live R2 write, scanner clearance, worker execution or cleanup was
performed. Retention and legal hold policy, activated asset deletion,
late-in-flight upload reconciliation, actual scanner, maintenance role
and approved worker composition remain unresolved. Teacher resources,
learner evidence, curriculum assets, institutional document versions and
brand assets require independent canonical consumer acceptance.

Do not merge until the integration owner resolves shared-file and
migration coordination and the exact integrated head passes acceptance.
