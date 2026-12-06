# Shared demonstration ecosystem

All names and counts below are synthetic acceptance fixtures, not partner commitments or actual member data. Use stable scenario-prefixed keys and existing entity types; SI-00 must map these to actual canonical entities and record IDs. Use deterministic dates anchored to a declared fixture epoch and site timezones, with no production writes.

| Fixture key    | Proposed entity / scope                                                                     |
| -------------- | ------------------------------------------------------------------------------------------- |
| demo-cogic     | National organization and governed network                                                  |
| demo-jur-a/b/c | Three jurisdiction scopes, four churches each (12 total)                                    |
| demo-church-a1 | Active site with facilitator and room                                                       |
| demo-church-a2 | Affiliated church without activated site                                                    |
| demo-church-b1 | Separate jurisdiction; negative access control                                              |
| demo-shu       | Independent South Hayward community university and community site                           |
| demo-bcs       | Certificate program owned by synthetic COGIC education operation; optional licensed partner |
| demo-thrivent  | Independent corporate education partner with explicitly limited grants                      |
| demo-fuller    | Optional synthetic curriculum/faculty/credential partner, not assumed contracted            |
| demo-unrelated | Unaffiliated organization for denial tests                                                  |

Programs: Issachar one-hour free leadership learning; AI academy four sessions (two delivery cadence variants); SHU single event plus multi-session adult programs; BCS synthetic six-course/two-pathway paid cohort, 25 participants and USD 500 illustrative tuition; Thrivent four-part free or sponsor-funded financial education. SI-00 may scale fixtures for fast regression while preserving denominators and test variation; document changes.

Personas: platform admin (bootstrap only), national executive, jurisdiction lead, church/site admin, registrar, room facilitator, instructor, participant, public visitor, finance administrator, program administrator, corporate partner analyst, optional external faculty/credential administrator and unrelated actor. Assign least privilege through canonical organization/operation/site/network/class scopes. Include learner with affiliations, unaffiliated learner, waitlisted/cancelled participant, no-show and completion/noncompletion outcomes. No shared credentials in source. Use approved synthetic sign-in; unrelated actor must not read or mutate protected data.

Shared lifecycle: bootstrap, approve affiliations/grants, establish sites, publish versioned programs/brand, deploy offerings and native Classes, enroll, record activity, complete, issue authorized credentials and reconcile reports. Preserve policy variants and independent organization ownership. Separate scenario-specific mutable keys to avoid collision; shared reference entities are read-only to parallel tests unless reset in isolated instances. Use existing disposable guard and migration runner; no shared mutable test DB. Record actual seed and cleanup commands, expected counts, revision and environment in foundation evidence.

For unavailable operations at Gate E, seed independently valid checkpoints through approved test setup, record how created and label discontinuities. Gate F must execute the real transaction chain. External email/SMS, payment, meeting and certificate delivery use approved sandbox destinations or explicit unavailable states. Never disclose real learner information.
