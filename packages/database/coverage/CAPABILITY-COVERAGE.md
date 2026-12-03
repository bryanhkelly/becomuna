# V0.4.4 — complete candidate disposition register

Baseline: V0.4.3 (348 tables); current targeted candidate V0.4.4 (357 tables). Source: complete read-only legacy catalog of 708 base tables; all columns inventoried. Every legacy table has one row in LEGACY-COVERAGE-MATRIX.csv. Candidate targets validated against the pinned model; same-named columns compared. The final 22 unmatched entries received individually reviewed candidate dispositions based on their actual columns.

| Disposition | Count |
|---|---:|
| consolidate | 373 |
| retain | 132 |
| extend | 188 |
| retire | 2 |
| generalize | 11 |
| introduce | 2 |

**100% catalog accounting, NOT 100% functional coverage.** A disposition is a candidate, not proof of semantic equivalence; same-named tables are not presumed equivalent. The column difference is a review cue, not an instruction to copy fields. The 2 deliberately excluded constructs are demo tenant and migration cutover. No legacy business records were read or migrated. Fourteen rows now reference targeted V0.4.4 candidate extensions; the matrix records their logical status. No extension/introduction is considered fully closed until its retained semantics and physical verification are demonstrated. Group-level mappings require application consumer review.

## Gate

Do not lock. Resolve G01–G17 in COVERAGE-GAPS.md, validate retained business verbs, execute PostgreSQL constraints and transactions. No migration or compatibility work.

## V0.4.5 checkpoint

Current logical candidate: 371 tables (14 new, 25 changed relative to V0.4.4). Forty-six legacy matrix entries refined in G05/G07/G08/G09/G16. Readback confirms all 708 legacy table keys remain unique and all candidate destinations exist in V0.4.5. Candidate disposition counts unchanged; no semantic parity or physical execution claim. See current gap register and model directory for residual requirements.

## V0.4.6 checkpoint

391 candidate tables, 20 additions and 36 changed existing definitions. Thirty-five legacy entries refined in G03/G04/G11/G15/G17. All 708 inventory keys remain unique with valid candidate targets or explicit retirement; no claim of semantic parity or physical execution.

## V0.4.7 checkpoint

397 candidate tables, 6 additions and 65 changed definitions. No legacy disposition changes. Product tiers and a `may_participate` read contract were added. All 708 inventory keys remain unique with valid candidate targets or explicit retirement. No claim of semantic parity or physical execution.
