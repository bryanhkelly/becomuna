# Register safety staff message contacts as 0241

## Meaningful changes

The product owner previously allocated 0241 to safety staff messages after placing the canonical inbox at 0240. The existing candidate, rather than a parallel implementation, is now the numbered forward artifact. It retains ordinary staff role display for a dual-role person, adds safeguarding, health and support colleagues to staff contacts, excludes expired roles and limits the ordinary-role suppression to the same organization. Because it changes an existing contact projection, 0241 is release first. No application routes or frozen migration files were modified.

Promoted the candidate's SQL function-level scenario into the canonical scenario runner and classified it in the test inventory; added explicit refusals of direct execution of both private projection helpers by the restricted app role.

## Verification

- Fresh compiled PostgreSQL 18.7 disposable database applied successfully. The registered scenario passed with staff classification, expired role exclusion, different-organization role and teacher relationship assertions; app-role direct helper refusals passed and the transaction rolled back.
- Migration register, artifact digests, generated schema, documentation and test architecture checks agree. Full historical migration equivalence and both exact-revision GitHub jobs remain mandatory.
- Earlier 0240 post-release readback on the live API's `/api/v1/health/ready` returned status ready, database ready, identity configured, and native media unavailable. This does not replace an authenticated Messages workflow.

## Remaining work

- Merge only after both independent jobs pass. Apply 0241 to primary only after the release and separate product-owner authorization. No 0241 or later migration was applied.
- 0242 remains reserved for password upgrade, group policy and roles; coordinate it before registering the graduation candidate.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Registered artifact](../../../../packages/database/schema/forward/0241-safety-staff-messages.sql)
- [Restricted scenario](../../../../packages/database/schema/scenarios/safety_staff_messages.sql)
- [0240 production evidence](2026-12-28-primary-0240-message-inbox.md)
