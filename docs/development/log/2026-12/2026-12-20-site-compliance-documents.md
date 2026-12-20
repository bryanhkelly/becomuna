# Site compliance documents and a ClamAV file scanner

Date: 2026-12-20

Site settings phase 2, product-owner directed: "upload documents like cert of occupancy". The product owner
pointed to the hadalian-test repository for scanner code; it has none that runs (a web client call to a
`/files/{id}/virus-scan` route its API never implemented, an unused `virus_scan` column and specifications
naming ClamAV), so the scanner was written here against the existing `FileScanner` contract.

## Meaningful changes

- **ClamAV scanner.** `apps/api/src/modules/files/clamav-scanner.ts` implements `FileScanner` with clamd's
  INSTREAM command. It reads the stored object through a short-lived signed GET, hashes it while streaming it
  to clamd, and returns clean only when clamd answers OK and the size and SHA-256 match the declaration.
  `loadFileScanner` reads `FILE_SCANNER_PROVIDER=clamav`, `CLAMAV_HOST` and optional `CLAMAV_PORT`,
  `CLAMAV_TIMEOUT_MS` and `CLAMAV_TLS`; a partial configuration is an error and no configuration keeps
  activation at 503. `createApp` uses it when no scanner is injected. This unblocks upload activation for
  every existing consumer once a clamd is provisioned.
- **Migration 0159-site-compliance-documents.** `site_compliance_documents` with type, title, issuer, number,
  issue and expiry dates, reminder days, notes, revision and archiving; a fifteen-type catalogue whose advice
  depends on delivery (a certificate of occupancy, fire inspection, lease or deed and emergency plan for in
  person and hybrid; liability insurance and a background check policy for every site); list, record (expected
  revision, replay-safe) and archive functions for people who manage the site, with audit events; and
  `issue_site_compliance_reminders`, which notifies site managers once when a document enters its reminder
  window and once when it expires. Notification class (action required), email purpose (schedule) and title
  gain the `site_compliance` source.
- **API.** `GET .../sites/{siteId}/compliance-documents`, `PUT .../compliance-documents/{documentId}` and
  `POST .../compliance-documents/{documentId}/archive`. The calendar reminder and communications dispatch
  workers issue compliance reminders in the same pass.
- **SDK and web.** The `site_compliance` notification subject (Schedule category) links to the site's
  documents. Site settings gains the Documents and compliance section (`/settings/documents`) from Brentwood
  `16452d7`, with the register, the advised documents still missing, record, update and archive.

## Verification

- `migrations:check` (157 at the time), `db:verify`, `db:migration-equivalence`, `db:scenarios`.
- API unit tests 368/368, including six scanner tests against a fake clamd (clean, infected, digest
  mismatch, oversize, unreachable, configuration). Integration: site compliance documents (catalogue,
  status windows, replay, conflicts, validation, archive, reminders and their class and title, isolation),
  site setup details, organization journeys, Launch Studio shared facts.
- SDK tests 71/71; web tests 323/323; lint and typecheck; `contracts:check`, `sdk:check`,
  `architecture:check`, `foundation:accept`, `docs:check`, `brentwood:check`, `brentwood:audit`,
  `brentwood:pages`.
- Browser regression: 10 personas, 114 destinations, 488 checks, including recording a document from the
  Documents and compliance section and reading it back.
- Brentwood: 1002 stories, 967 unit tests, 244 foundation tests, package build and installed-consumer check.

## Remaining work

- 0159 was applied to primary on 2026-12-20 ([primary 0159](2026-12-20-primary-0159.md)).
- Renumbered from 0158 to 0159 when merged with `0158-edit-ended-appointments`, which primary already held; its wrapper now guards that ledger row.
- Provision a clamd next to the API with current signatures and StreamMaxLength of at least 100 MiB, then set
  the scanner variables. Not verified against a real clamd here: its signature download is not reachable from
  this environment.
- Attach scanned copies to compliance documents: done in the same migration before it reached primary; see
  [document uploads](2026-12-20-document-uploads.md).

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Platform handoff: storage and scanner configuration](../../../api/workstreams/ws-platform/HANDOFF.md)
