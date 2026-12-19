# December 19, 2026 — People for learners, guardians and instructors: data and API (slice 5)

The product owner asked to start slice 5 of People: what learners, guardians and instructors see of their own circles, and contact sharing. This change adds the data functions in `0150-my-people` and the API routes over them. The web follows.

## Meaningful changes

- **Migration `0150-my-people`** adds functions only. No table changes.
  - `my_people` reads the signed-in person's circles, derived only from their own records:
    - a learner sees the staff of each class they learn in, their classmates, and the members of their active study groups;
    - an instructor sees the learners, co-teachers and learners' guardians of each class they teach;
    - a guardian sees, for each child, the child's class staff and other guardians.

    Nobody can search for anyone else. For each person, it also returns a class whose correspondence rules let the reader message them.

  - **Contact sharing** is a `contact_sharing` consent for one class, recorded through the existing `consents` and `consent_scopes` tables. The class's consent scope is created on first use.
    - The person who consents shares their own email and phone. An adult learner shares their own; a guardian of a learner under 18 shares the guardian's.
    - A learner without a birth date counts as under 18.
    - Only classmates and study group members see shared details. Staff use their directory.
    - The learner can always withdraw, and withdrawing hides the details at once.
  - `my_contact_sharing` lists the choices the reader makes: one per class they learn in, and per class each child learns in.
  - `set_contact_sharing` records a choice. Repeating the same choice changes nothing.
- **API routes** in the new `people` module:
  - `GET /api/v1/me/people` (`listMyPeople`) returns the circles, each with its people;
  - `GET /api/v1/me/contact-sharing` (`listMyContactSharing`);
  - `PUT` and `DELETE /api/v1/me/contact-sharing/{classId}/{personId}` (`shareMyContactDetails`, `withdrawMyContactDetails`).

  The routes refuse the following:

  | Request                                             | Response |
  | --------------------------------------------------- | -------- |
  | A choice for a person the reader may not decide for | 404      |
  | A learner under 18 sharing their own details        | 422      |
  | A guardian sharing for an adult                     | 422      |

- Contract and SDK regenerated.
- Allocation recorded in the migration register, and STATE.json updated. Not applied to primary.

## Remaining work

- Apply `0150-my-people` to primary. This needs the product owner's authorization.
- The web:
  - a People entry for learners, guardians and instructors;
  - their circles;
  - the sharing choice in account settings.
- Sharing with a single study group rather than the whole class.

## Verification

- `migrations:check`, `db:verify` and `db:migration-equivalence` passed on a disposable PostgreSQL 16.
- A rolled-back SQL smoke run on the seeded browser database covered:
  - an adult learner, a minor classmate, a teacher, and the minor's guardian;
  - the guardian sharing her own email for the child, and the classmate then seeing it;
  - the minor refused when sharing for himself, but allowed to withdraw;
  - a person with no relationships seeing nothing.
- The learning journey integration test passed, including a new People step:
  - the learner's class circle;
  - a learner without a birth date refused, then sharing once adult, twice, with the same result;
  - the teacher sees the learner without contact details, and is refused deciding for them;
  - a gradebook-only guardian sees no child circle and is refused;
  - withdrawing twice leaves one granted and one revoked decision.

## References

- [Forward migration](../../../../packages/database/schema/forward/0150-my-people.sql)
- [Routes](../../../../apps/api/src/modules/people/routes.ts)
- [Integration journey](../../../../apps/api/tests/integration/learning-journeys.test.ts)
- [Slice 4 web log](2026-12-19-people-circles-web.md)
