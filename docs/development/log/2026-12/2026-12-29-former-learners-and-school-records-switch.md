# Finding former learners, and official records for schools only

Date: 2026-12-29. Product-owner directed: "a community learning center should know that last summer billy did robotics 1". Base revision `37a5a29c`.

## Meaningful changes

- **People search**: searching Everyone also finds learners whose classes have all ended. In one organization, a search with no match offers "Search former learners". The person record already listed past programs and classes with their dates and completion; the person could not be found by name without first choosing Former learners.
- **Official records switch**: organization settings offer it only to programs of the type School, and to any other program that already has it on or in use. Every program keeps its learning history without it.

## Verification

- `location-browser-journey.mjs` finds a learner whose one noncredit class ended last summer, from both searches, and reads the class, its dates and Completed on the person record.
- `official-record-programs.test.ts` covers which programs are offered the switch.

## Limitations

- The API does not refuse the switch for another type of program; the screen no longer offers it. The type of a program classifies it and does not gate what it can do.
- A search still matches a first or a last name, not both typed together.

## Remaining work

- None for this slice.

## References

- [Academic records and credentials](../../../product/ACADEMIC-RECORDS-AND-CREDENTIALS.md)
- [Guardians read official records](2026-12-29-guardians-read-official-records.md)
