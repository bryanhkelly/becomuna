# WS-04 legacy disposition

| Retained behavior                              | Disposition             | Current contract                                                                                                                            |
| ---------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Assignment authoring and class allocation      | Reimplemented           | Draft, edit, recipient pin, publish, common gradebook item                                                                                  |
| Learner submission and resubmission            | Preserved and corrected | Append-only submission attempts with immutable revisions                                                                                    |
| Teacher feedback, scoring, correction, release | Preserved and extended  | Immutable evaluation revisions with stale-head checks                                                                                       |
| Learner dashboard and curriculum navigation    | Reimplemented           | Pinned curriculum activities, completion, and progress projection                                                                           |
| Private learner notes                          | Reimplemented           | Learner-only lesson note command and read projection                                                                                        |
| Assessment items/forms and attempts            | Reimplemented           | Published item/form versions, administrations, access grants, fixed attempts                                                                |
| Assessment scoring and moderation              | Reimplemented           | Appointed scorer, response-score revisions, pinned result, explicit review/adoption                                                         |
| Shared credit and noncredit gradebook          | Consolidated            | Native Class enrollment and one gradebook; no WS-04 academic credit                                                                         |
| Activity completion and noncredit recognition  | Reimplemented in part   | Durable completion evidence and released evaluated outcomes; policy-driven final completion remains tied to an applicable completion policy |
| Teacher guides and standards blueprints        | Deferred, not retired   | No canonical model or activated shared document contract exists; do not invent a parallel table or storage provider                         |
| File attachments                               | Deferred, not retired   | Consume WS-00's future shared file metadata/access contract; no speculative storage                                                         |
| Sections/Class Versions                        | Retired                 | Native Class only                                                                                                                           |
