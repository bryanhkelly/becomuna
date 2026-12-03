# WS-02 legacy disposition

CAN OS was inspected through GitHub at the recorded revisions. The pre-OpenAPI tree is `cfd7346d5ab1e11a6f2714f52e4a227874dce862`. The final anchor is `e8a513cded5e3140551f92e2ef464444b49f3324`. No CAN OS tree was copied into this repository.

## Sources read

| Revision    | Path                                                              | What it establishes                                                                                                                                                                       |
| ----------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| pre-OpenAPI | `src/domain/noncredit-self-enrollment.ts`                         | Publication and self-enrollment are separate. Replay matches delivery, close time, capacity, and consent. Capacity and a published course, adoption, and deployment are required.         |
| pre-OpenAPI | `src/modules/classes/native-class-guardian-enrollment.server.ts`  | A guardian enrolls a verified dependent who need not have a login. Replay must name the same learner. A completed class requires a repeat authorization that the new enrollment consumes. |
| pre-OpenAPI | `src/modules/enrollment/registrar-enrollment-exit.functions.ts`   | Registrar enrollment changes are a staff path, not a learner self-service path.                                                                                                           |
| pre-OpenAPI | `src/modules/sites/academic-program-catalog.server.ts`            | Program catalog reads are scoped to the site and are not the same command as class enrollment.                                                                                            |
| pre-OpenAPI | `src/modules/learning/curriculum-authoring.server.ts`             | Authoring writes the course structure. Publication is a later decision over that structure.                                                                                               |
| pre-OpenAPI | `src/domain/admissions-offer-lifecycle.ts`                        | An admission offer expires and is not a class enrollment.                                                                                                                                 |
| pre-OpenAPI | `src/modules/programs/native-offering-adoption-command.server.ts` | Adopting an offering is an approval over an existing offering, not a manufactured authorization.                                                                                          |
| pre-OpenAPI | `src/domain/program-offerings.ts`                                 | Offering configuration is distinct from a deployed class.                                                                                                                                 |
| final       | `apps/api/src/curriculum-authoring.contracts.ts`                  | A course is modules, lessons, activities, and resources. Publish confirms an expected revision. It does not create placeholder content.                                                   |
| final       | `apps/api/src/catalog.contracts.ts`                               | Catalog publication stays its own contract.                                                                                                                                               |
| final       | `apps/api/src/programs-offerings.module.ts`                       | Programs and offerings remain one module boundary.                                                                                                                                        |
| final       | `apps/api/src/public-noncredit-catalog.controller.ts`             | Public noncredit discovery is separate from the authenticated enrollment command.                                                                                                         |

## Disposition

| Legacy requirement                                      | Decision          | Becomuna contract                                                                                                                               |
| ------------------------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Publication, deployment, registration, and enrollment   | Retained          | Separate commands. Publication does not open registration or create a class.                                                                    |
| Credit and noncredit on one enrollment                  | Retained          | `class_enrollments.credit_mode`. Credit also requires a school, a credit-eligible offering, an unexpired offer, and a person-operation profile. |
| Guardian enrollment of a dependent                      | Retained          | Enrollment scope on `guardian_authorities`. The actor may name that dependent.                                                                  |
| Registrar enrollment inside assigned scope              | Retained          | `write_enrollment` through `actor_covers` or the registrar role.                                                                                |
| Capacity, reservation, and waitlist                     | Retained          | Hold, join, claim, release, and promotion share eligibility with enrollment.                                                                    |
| Repeat versus course attempt                            | Retained          | Repeat authorization is consumed by the class enrollment. A new attempt abandons the started attempt on that same enrollment.                   |
| Curriculum authoring before publication                 | Retained in part  | Units, lessons, activities, assets, rights, and a review decision. Publish validates them.                                                      |
| Operating authorization before deployment               | Retained          | Deployment binds an existing approved authorization and does not insert one.                                                                    |
| Idempotent replay of the same terms                     | Retained          | Same key and same material payload replays. A different start, end, or structure conflicts.                                                     |
| Sections and Class Versions                             | Retired           | The class is the placement unit.                                                                                                                |
| Cohort membership as class access                       | Retired           | `join_cohort` does not insert a class enrollment.                                                                                               |
| Consent digest and adult confirmation                   | Deferred          | CAN OS stores consent version and sha256. This enrollment command does not yet.                                                                 |
| Teacher guides, standards blueprints, and marketplace   | Deferred          | Final authoring contract includes them. This publication contract does not.                                                                     |
| Waitlist email, completion, and assessment finalization | Deferred          | Those CAN OS modules are not enrollment placement.                                                                                              |
| Purchase and entitlement issuance                       | External to WS-08 | A positive price is checked. The programs module does not create the entitlement.                                                               |
