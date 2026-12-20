# One document upload component, and scanned copies of site documents

Date: 2026-12-20

Product-owner directed: "every doc upload should use a common component defined in brentwood that includes this
capability". Builds on the site compliance documents change logged earlier today.

## Meaningful changes

- **Brentwood `402b69d`.** `DocumentUploadField` is the shared document upload control: the file, optional
  details with issue and expiry dates and reminders, the stored copy, and where the upload and malware check
  stand. `DocumentRegister` is the generic register of tracked documents, with a "View copy" command. The site
  settings Documents and compliance section is built from them.
- **Every web upload uses it.** Site compliance documents, the curriculum file and plan upload, and the
  assignment submission attachment now render `DocumentUploadField`. `apps/web/src/lib/document-upload.ts`
  holds the shared steps (hash, reserve, PUT with progress, verify and scan) and reports progress in the
  component's shape.
- **Migration 0157, amended before it reaches primary.** `site_compliance_uploads` binds an upload to one site;
  `site_compliance_documents.file_upload_id` holds a document's copy. `reserve_site_compliance_upload` reserves
  on the site's current operation for people who manage the site (PDF, PNG, JPEG or WebP, up to 25 MB);
  `finish_site_compliance_upload` records the scan evidence once the API has verified the stored bytes and the
  scanner cleared them; `read_site_compliance_document_file` serves a current document's copy.
  `record_site_compliance_document` takes the finished upload (leaving it out keeps the copy a document has)
  and audits it. A trigger stops a site copy from being activated as a shared asset, so catalog, assignment
  and distribution paths cannot reach it.
- **API.** `POST .../compliance-documents/uploads` (reserve, returns a signed PUT),
  `POST .../compliance-documents/uploads/{uploadId}/finish` (verify, scan, finish; 503 without a scanner) and
  `GET .../compliance-documents/{documentId}/file` (a 60-second signed link). Records carry `file` and accept
  `fileUploadId`.
- **Web.** Recording or updating a site document can attach a copy; the register shows the copy's name and opens
  it in a new tab through the signed link.

## Verification

- `migrations:check` (157), `db:verify`, `db:migration-equivalence`, `db:scenarios`.
- API unit 368/368; SDK 71/71; web 323/323; lint, typecheck, `contracts:check`, `sdk:check`,
  `architecture:check`, `docs:check`, `brentwood:check`, `brentwood:audit`, `brentwood:pages`.
- Integration: site compliance documents now also covers reserve, replay and payload conflict, an infected file
  refused, finish and its replay, the generic activation path blocked, attach, replay, keeping the copy on a
  later save, download, a document with no copy, a copy refused on a second document, the audit record, and
  another organization's manager refused upload and download. Site setup details, organization journeys and
  the file platform suite (launch workflows) pass.
- Browser regression: 10 personas, 114 destinations, 488 checks.
- Brentwood: full Storybook, unit, foundations, docs, naming, page contracts, build, publish and
  installed-consumer checks.

## Remaining work

- Apply 0157 to primary (needs owner authorization), and provision clamd before copies can be attached in
  production; without a scanner the finish step answers 503.
- The learner assignment attachment flow already looked broken before this change: it begins uploads with
  the assignment revision purpose and never activates them, while submission requires an activated upload for
  the learner's recipient. It now uses the shared component but keeps its existing calls; fixing it is a
  separate task.
- The browser regression does not attach a copy, because its API runs without storage or a scanner.

## References

- [Site compliance documents](2026-12-20-site-compliance-documents.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
