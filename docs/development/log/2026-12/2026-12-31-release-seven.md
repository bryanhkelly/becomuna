# Release seven: documents on records, teaching follow-up, public programs, class dates and writing help

Migrations 0301 to 0305 and their application code, integrated on one revision. The slices have their own entries; this one records the integration.

## Meaningful changes

- **Primary.** 0300, which was release first, was applied after API release `6deb143fd` was live. 0301 to 0305 only add to the schema or replace functions, and were applied ahead of this release.
- **Public access.** The six operations that the public program and event pages use without signing in are declared with their evidence in the component registry. `foundation:accept` refused the release until they were.

## Verification

- On `f4a3b19ee`: the API integration suite (174 tests), the browser suite (10 personas, 61 destinations, 224 checks), the unit tests and the database scenarios passed. Every other CI step passed on `ad3441194`, which adds only the registry entries.
- 0300 to 0305 were applied to primary between 17:47 and 18:17 UTC and read back: 305 rows, checksums as in the manifest. No existing row changed. The API stayed ready.

## Remaining work

- Drafts for writing need an AI provider key and stay off until one is set.
- `WEBSITE_INQUIRY_SECRET` is not set in production. Website inquiry forms work, but a form a visitor has open is refused after the API restarts.

## References

- [Documents on records](2026-12-31-record-documents.md)
- [Teaching follow-up and lesson plans](2026-12-31-teaching-follow-up-and-lesson-plans.md)
- [Writing help](2026-12-31-writing-help.md)
- [Release six](2026-12-31-release-six.md)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
