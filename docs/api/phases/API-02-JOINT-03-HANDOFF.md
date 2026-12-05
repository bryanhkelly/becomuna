# API-02 dependency handoff to JOINT-03

## Registrar attendance consumption

Status: open; database-owner review required.

The authenticated reference scenario in run 47470483790 successfully wrote and
corrected attendance, but the registrar's `GET /api/v1/daily-attendance` did not
return the corrected row. The synthetic Fields registrar has the
`read_attendance` and `write_attendance` role permissions. The restricted
`becomuna_auth.my_daily_attendance(uuid,integer,uuid)` function in migration
0013 checks self, effective individual grant or guardian authority. It does not
explicitly check scoped registrar role permission. Confirm the effective grant
and workspace decision before selecting a fix.

JOINT-03 owns any change to this restricted function or authorization policy.
Preserve operation, deployment and site boundaries, effective grants and
purpose-bound guardian authority. Do not grant raw table access.

Acceptance must prove authorized registrar retrieval of the exact corrected
attendance ID and supersession lineage, learner self retrieval, permitted
and denied guardian retrieval, revoked staff permission and foreign operation
isolation, using the canonical API and independent persisted readback.

Run 47471113219 also returned HTTP 404 for authenticated learner-b in the
Fields workspace. Investigate the API requireOperationWorkspace gate and
learner operation membership resolution before the restricted read executes.
Both attendance retrieval cases remain open. The academic consumption
candidate is isolated from these blocked cases; it does not certify either.
No schema or authorization change is included in this handoff.
