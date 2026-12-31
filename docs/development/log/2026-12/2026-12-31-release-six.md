# Release six: announcements, My Learning, class scheduling, day checks and registration deadlines

Migrations 0292 to 0300 and their application code, integrated on one revision with the SHCU class packages. The slices have their own entries; this one records the integration.

## Meaningful changes

- **Primary.** 0291, which was release first, was applied after API release `0195ca394` was live. 0292 to 0299 add to the schema or replace functions, and were applied ahead of this release.
- **Class page.** The gradebook, period grades, assessments and lesson guides load when their tab is first shown, because the staff class page had grown past its size limit. The "Lesson guides" tab opens; its name was missing from the list of tabs.
- **Weekly dates.** The count of dates uses the Brentwood text component for its status.
- **Learning journeys.** The journeys test no longer sends a file name, which the served contract does not have yet.

## Verification

- On `0d3143843`: the API integration suite (161 tests), the browser suite (10 personas, 61 destinations, 224 checks) and the remaining CI steps passed.
- 0291 to 0299 were applied to primary between 10:38 and 10:57 UTC and read back: 299 rows, checksums as in the manifest. No existing row changed. The API stayed ready.
- The `verify` job on `23865fea0` failed: the Brentwood audit and the size limits were not part of the checks run before the push. Both are now, and pass with the two changes above.

## Remaining work

- None. 0300 was applied after its API release was live; see [release seven](2026-12-31-release-seven.md).

## References

- [Announcements, templates and follow-up](2026-12-31-announcements-templates-and-follow-up.md)
- [My Learning in one read](2026-12-31-my-learning-in-one-read.md)
- [Class schedule clashes](2026-12-31-class-schedule-clashes.md) and [weekly class sessions](2026-12-31-weekly-class-sessions.md)
- [Institution day checks](2026-12-31-institution-day-checks.md)
- [Registration deadlines](2026-12-31-registration-deadlines.md)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
