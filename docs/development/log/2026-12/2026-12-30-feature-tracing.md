# Which operations have a screen

Date: 2026-12-30 UTC. Backlog item 12: show from source where a feature has an API but no usable screen, or a screen without an operation behind it. Implemented on `work/trace` from `1893d7d44`; not merged or deployed.

## Meaningful changes

- **The check.** `npm run features:check` reads every SDK call in the web source, follows it through components, helpers and the SDK's own wrappers, and names the pages that reach it. It joins this by operation to the route, module, request evidence and capability id. `-- --json` prints everything.
- **The list.** Operations no page calls are in `scripts/operation-screen-gaps.json`, by reason: public site, machine, webhook, internal, another operation, not built yet. The check fails for a new operation with no caller and no entry, and for an entry that now has a caller or no longer exists. It also fails for a call whose path cannot be read or is not in the contract.
- **Where it runs.** The pre-push checks, `npm run check` and the `verify` job. It takes about two seconds.

Of 1,111 operations, 1,051 are called by a page or the application shell and 60 are not: 7 machine, 3 webhook, 3 internal, 28 done through another operation, 19 not built yet.

No page calls an operation the contract lacks. Three pages call no operation, and none should: the sign-in return, not found and the public documents.

### What people cannot do today

The "not built yet" operations, read by hand and most valuable first. Each was checked in the web source, the API and the database.

1. **Upload a document for the organization** (`createUploadedDocumentVersion`). Nothing else creates the documents that five forms ask for: reporting coverage, credential authority, gradebook sharing, launch sources and website approval. Without one, the first three and a launch document source cannot be submitted.
2. **Turn on the inquiry form of a school website** (`publishWebsiteForm`). The public page shows the form only when one is published, and nothing else publishes one.
3. **Attach a file to an assignment** (`setAssignmentFiles`). Learners see a place for the teacher's files that a teacher cannot fill.
4. **Give a service request to a provider** (`matchProfessionalEngagement`). Staff can send a request and it stops there; no operation lists the requests either.
5. **Complete a service and record the provider's earnings** (`completeProfessionalEngagement`).
6. **Share a meeting with a partner organization** (`issueExternalResourceGrant`). The class schedule offers meetings shared by partners, but no screen shares one.
7. **Open the file one handed in** (`createOwnedUploadDownload`). A learner sees the text of earlier work, not its attachment; the read of earlier work does not name the file either.
8. **Set an award aside for an enrollment** (`reserveOrReleaseLearnerBenefit`). A learner sees the balance and cannot use it.
9. **Rename, archive or restrict a tag** (`updateTag`). A misspelled tag stays.
10. **Stop sharing a meeting** (`revokeExternalResourceGrant`). Needed together with 6.
11. **Set the organization's own requirements for its sites** (`publishSiteRequirement`).
12. **Record whether a site meets a requirement, and see past results** (`evaluateSiteRequirement`, `listSiteRequirementEvaluations`).
13. **Say who does a launch task** (`assignLaunchTask`). Tasks can be added, ordered and completed, but have no owner.
14. **Link finished work to a launch workstream** (`linkLaunchOutput`). The page lists linked work and offers no way to link any.
15. **Publish the launch message for a site** (`publishLaunchCommunicationPackage`). Nothing reads it yet, so its use needs deciding first.

Not ranked: cancelling an unfinished upload, reading one external resource, and cancelling a subscription, which nothing sells.

## Verification

- `scripts/feature-tracing.test.mjs`: calls followed through components, constants, templates and the SDK; unused code and types not counted; the list only shrinks; capability ids.
- Removing, inventing and misplacing entries in the real list each made the check fail and name the entry.
- Formatting, lint, documentation, architecture and pre-push script tests pass locally. API integration and browser suites were not run; no product code changed.

## Remaining work

- Build the gaps above; each removes its entry.
- The check proves that a page can reach a call, not that a person can. It does not see a control hidden by permission or an impossible condition, a page nothing links to, or a chooser that is always empty (as in 1 and 6).
- An operation counts as covered when one page calls it, even if another role still lacks it.
- Buttons that do nothing are not reported: in source they look the same as the inert handlers of loading views.
- 848 operations are not named in the capability register, so their capability is blank.

## References

- [Capability register](../../../capabilities/README.md)
- [Agent development coordination](../../README.md)
