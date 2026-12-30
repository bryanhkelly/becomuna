# Learner 360: age, credit and recognition

Product-owner assignment: continue Learner 360, retaining adult and K–12 learners and academic credit, certificates and badges. Base revision `c94b14905ae580effae65ce3ce112221926cb7f9`.

## Meaningful changes

- Keep the canonical Brentwood PersonProfilePage and Learning tab. Applications or issued credentials can open Learning even without a learner role, placement or academic student ID.
- Read the credit mode of actual placements and distinguish credit, noncredit and mixed participation. Current class counts use distinct classes and valid active placements, not historic rows. Neither age nor credit mode claims accreditation.
- Staff enrollment action availability follows personal effective workspace capabilities, organization, selected operation and placement state; program-wide commands exclude site-scoped sessions. Academic and official-attendance links use their applicable read grants, not admissions availability. The API remains authoritative for site/class authorization.
- Guardian collection controls are not shown for recorded adults. Unknown birth dates and unknown pickup policies are not treated as verified facts. The age classification of a class does not decide the learner's age.
- Authorized academic readers can read and download immutable issued transcripts directly in Learner 360 through the canonical, learner-filtered operation API; bounded/incomplete reads and failures are not presented as confirmed emptiness.
- Recognition is distinct from academic standing; expired and revoked issued awards are named correctly. Supplemental read failures are visible and retryable. No new database, API, generated contract, Brentwood pin or production migration.

## Verification

- Local focused person-record suite: 19/19 tests passed; all changed files formatted with the repository configuration and browser script syntax checked. Projection tests cover applicant and credential-only records, effective workspace and delegated denial, program/placement scope, mixed credit, current class counts and credential status.
- Browser regression extends the actual registrar-enrolled adult and guardian-enrolled minor noncredit journeys with the persisted learner page and checks for incorrect academic and release UI. Full exact-candidate CI remains the integration gate.

## Remaining work

- Staff Registrar's placement filtering and approved Brentwood promotion remain separate; do not claim exact filtered academic results from its link alone.
- The canonical person-details credential read currently uses organization-manager or academic-record read authority and does not return credential kind. Noncredit credential issuers need a separately coordinated, scope-correct credential read and explicit kind/verification presentation; do not broaden academic authority or infer a badge from its title.
- The existing graduation browser journey now reads back the transcript issued by the registrar through Learner 360, downloads its real PDF and checks that a second student does not see it. No new setup data or product fixtures were added. Verify mixed-program browser outcomes and real badge/certificate issuance and readback. Live primary HTTP acceptance is separate.

## References

- [Learning tab](../../../../apps/web/src/components/person-record/person-learning-tab.tsx)
- [Learner projections](../../../../apps/web/src/lib/learner-record.ts)
- [Person record tests](../../../../apps/web/tests/person-record.test.ts)
- [Browser regression](../../../../scripts/web-browser-regression.mjs)
