# Deliberate exclusions — V0.4.4

| Legacy construct | Decision | Preserved capability |
|---|---|---|
| demo_school_tenants | Retire special synthetic tenant | Ordinary organizations, operations and sites; synthetic fixtures only in clean verification database |
| academic_enrollment_cutover_links | Retire migration-only linking | Canonical enrollment and academic record integrity; no legacy cutover or data migration |
| Instructional Sections and Class version/offering identities | Consolidate, not retire business capability | Stable Class, enrollment, staff, curriculum adoption, registration and authorized official grades |
| Separate noncredit registrations and certificates | Generalize, not retire business capability | Common enrollment, Gradebook, learning outcomes and credentials |

The matrix contains two explicit table retirements. Other legacy constructs are candidates for consolidation or generalization, not automatically discarded. Verify no independent required product behavior is lost. No deletion or mutation of legacy data or repository.
