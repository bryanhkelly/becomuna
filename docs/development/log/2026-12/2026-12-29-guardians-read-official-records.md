# Guardians read a child's official records

Date: 2026-12-29. Product-owner directed: "parents/official guardians (and students i would argue) can see official records directly". Base revision `2b8987b0`.

## Meaningful changes

- **Migration `0246-guardians-read-official-records`** (release first, applied to primary at 2026-12-29 22:27:50 UTC). Transcripts, graduation progress, student records, and the transcript and diploma files now accept a guardian the school verified for academic records. The award file accepts one verified for credentials. All use the existing `can_guardian_read_achievement` check; no new rule and no change to any existing authority. `child_record_programs` lists the programs whose records of a child the guardian may read.
- **API**: `listChildRecordPrograms` is new. Report card grades, transcripts, awards and the award file take an optional `learnerId` for a guardian reading a child's. A child the database does not confirm answers 404.
- **Family page**: report cards, transcripts, graduation and awards open in the guardian's own account, program by program, with their files. Where the school has not opened them, the page says so and what to ask for.
- **Confirming a guardian** now opens records without extra steps: "Report cards and academic records" and "Credentials" start ticked, and the guardian role is given with the confirmation. A guardian who made their own account was refused before, because they never received it.
- Students already read their own records, and still do.

## Verification

- `SCHOOL-OPS-01` in `reference-workflows.test.ts` passed: a guardian reads the transcript, report card grade, graduation progress and diploma file only once they hold both the role and a verified authority. Refused: the role alone, an enrollment-only authority, another child, another school, another account, issuing a diploma, and a revoked authority.
- The award lifecycle scenario opens an award's file for a guardian verified for credentials, and refuses one verified for academic records only.
- The graduation browser journey passed against the production web build, the canonical API and a disposable migrated database: the guardian reads one child's progress and the confirmation note, and downloads another's diploma and transcript. No blocking accessibility findings.

## Limitations

- Existing authorities are unchanged. Staff add the two purposes to them where they are missing.
- Primary has no issued records, and nothing has been tested there.

## Remaining work

- Hide the official-records switch for programs that are not schools.

## References

- [Academic records and credentials](../../../product/ACADEMIC-RECORDS-AND-CREDENTIALS.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Graduation in the browser](2026-12-29-graduation-browser-and-document-files.md)
