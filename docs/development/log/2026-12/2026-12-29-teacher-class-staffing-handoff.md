# Teacher 360 class staffing handoff

[WS-PEOPLE-LIFECYCLE-360](../../work/PEOPLE-LIFECYCLE-360.md). Implementation candidate based on Becomuna main `39571222da2d76062e67c298c5ff3667e1665e88`.

## Meaningful changes

- The Class Administration staffing form is a cohesive application feature in its existing Brentwood slot, not a new page or visual component library. Its selected person is read through the existing organization person's exact, scoped, abortable SDK request, not assumed from a URL or from the first directory page.
- An unavailable or refused handoff shows a notice and leaves the field blank. A resolved person is named even when absent from the bounded directory results. The form's identity includes workspace, class, handoff and resolved person, so changing those parameters discards the previous draft.
- Preserve the existing canonical class staff assignment command, placement eligibility, role permissions and date interval. An accepted receipt links to the assigned person's Teaching record only when the viewer may open it. No API definition, schema, package pin or migrations changed.

## Verification

- All 17 person-record tests pass locally, including three new exact identity, draft key and encoded record link cases. Focused lint, formatting and browser-script syntax checks pass. Focused TypeScript verification of the extracted staffing feature passes against the available local SDK and earlier installed Brentwood archive; exact-revision CI still governs the complete web build. The reconstructed local documentation inventory (688 Markdown files) has zero errors, and the 39 documentation/architecture tool tests pass.
- Extended the real authenticated disposable browser journey: refuse a foreign person, start at the existing teacher record, select the existing class by name, verify the exact selected person after reload, submit the real assignment, independently read its returned identity through the person API, then follow the receipt back to the Teaching record and reload it. This test has not yet executed on the candidate.

## Remaining work

Wait for both required checks on the exact candidate before integrating it into main. Confirm deployment separately. The full local web checkout and exact approved archive are not available for complete local typecheck/browser execution; the prior checkout's study group policy requires a newer SDK, and downloading the full current vendor archive did not complete locally. Keep the existing approved pin. Independent Registrar promotion remains blocked by the existing Brentwood release gate. No primary changes are required.

## References

- [People lifecycle work specification](../../work/PEOPLE-LIFECYCLE-360.md)
- [Learning and instruction](../../../product/LEARNING-AND-INSTRUCTION.md)
- [Class staffing feature](../../../../apps/web/src/components/class-staff-assignment.tsx)
- [Canonical browser regression](../../../../scripts/web-browser-regression.mjs)
