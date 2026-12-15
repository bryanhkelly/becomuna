# Stage 0 evidence preservation and verification

The first integration attempt on `db5c0b27a902bdbf7f5fd5c49b0cdb07cba607e7` failed lint in five transient source-characterization scripts. The historical observations remain reproducible from their pinned Git revisions, but those scripts should not be retained as permanent product tests that assert obsolete baseline deficiencies or dynamically extract implementation code.

- [api-reconciliation-institutional-baseline.mjs](https://github.com/bryanhkelly/becomuna/blob/79aa1927beb46c256b8119be4e91d40d83e0b437/scripts/api-reconciliation-institutional-baseline.mjs)
- [api-reconciliation-intelligence-baseline.mjs](https://github.com/bryanhkelly/becomuna/blob/c085bf99f747a53f8f1a4fae2a2d66669d88f24a/scripts/api-reconciliation-intelligence-baseline.mjs)
- [api-reconciliation-marketplace-baseline.mjs](https://github.com/bryanhkelly/becomuna/blob/c1229db9f37a3fec7372c463d18d5e885553d05f/scripts/api-reconciliation-marketplace-baseline.mjs)
- [api-reconciliation-communications.test.mjs](https://github.com/bryanhkelly/becomuna/blob/1cb0b7a1386c484732d536649d7dfe9229513fa0/scripts/api-reconciliation-communications.test.mjs)
- [api-reconciliation-learning.test.mjs](https://github.com/bryanhkelly/becomuna/blob/4f005d3986bb54083d5e8d4d30f49ac21698b12e/scripts/api-reconciliation-learning.test.mjs)

The discovery and personal-learning checks now exercise actual SDK exports and request transport through the canonical SDK test suite. Personal learning retains the conservative multi-unit behavior until the authorized ordered curriculum projection is extended; the characterization is not a claim that AR-03 is complete. Existing communication integration tests remain authoritative for persisted mutation acceptance. Source observation counts and the original commits are preserved in issue #119 and the crosswalks.

No lint or CI checks were disabled. No migration, generated artifact, primary database, or production deployment was changed. The next CI revision must pass both canonical jobs, and independent review remains required.
