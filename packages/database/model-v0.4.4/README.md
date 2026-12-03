# V0.4.4 — current logical candidate

`logical-model.json` is the full merged candidate (357 tables). `delta.json` contains the nine additions and five replacements relative to the byte-verified V0.4.3 baseline; it is the reviewable change set, not a database migration. The prior baseline dictionaries and SQL fragments are historical and do not include the new definitions. Use the merged JSON as the current source; regenerate dictionaries and physical DDL after closing remaining gaps.

See `../coverage/CAPABILITY-COVERAGE.md`, `../coverage/COVERAGE-GAPS.md`, `../coverage/BUSINESS-VERB-COVERAGE.md`, and `VERIFICATION-ADDITIONS.md`. Static checks only; no physical PostgreSQL schema has been executed. No API or UI scope.
