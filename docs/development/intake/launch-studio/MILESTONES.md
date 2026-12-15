# Launch Studio integration milestones

**Revision 5 companion · 2026-12-15.** Milestones decompose program completion; they are not separate work IDs. Each milestone merges to `main` when its evidence is recorded in a uniquely named development log. Independent acceptance remains separate from agent verification.

| Milestone | Scope                                                                                         | Primary evidence                                                |
| --------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| **M0**    | Intake Revision 5, owner dispatch, `STATE.json` alignment, recovery inventory refresh         | This intake, handoff log                                        |
| **M1**    | Foundation privacy and consolidation: #163/#164 on current `main`, provider-off regression    | Launch workspace tests, redaction readback                      |
| **M2**    | Renderer + registry-driven template install in owning modules                                 | Installer tests, incompatible-pack rejection                    |
| **M3**    | Manual website vertical slice (Scenario A): authorized scenario institutions on disposable DB | W-A01–W-A08, brief → server compile → publication readback      |
| **M4**    | Durable Launch Intelligence admission + fixture execution                                     | I-A01–I-A07, `launch-ai-*` integration                          |
| **M5**    | Conversational shell + resume (Scenarios D, E)                                                | Production-built browser, persisted brief                       |
| **M6**    | Shared AI provider routing + Gloo recovery (fixture; live when authorized)                    | [AI provider addendum](AI-PROVIDER-ADDENDUM.md), Scenarios C, F |
| **M7**    | OUTCOME-PARITY domain outputs + operational transition (Scenario H)                           | Scenario register rows, native readback                         |
| **M8**    | Independent review, primary migration evidence where authorized, program closure              | W-A10, I-A09, coordinator sign-off                              |

**Critical path:** M0 → M1 → M2 → M3 → M4 → M5, with M6 parallel to M3+ where shared AI changes do not block manual publication. M7 follows M3 and domain readiness. Live Gloo (M6 attestation) is optional for M3 closure.

**Non-goals for agent closure:** production deployment, paid provider activation, real public publication, self-certified independent acceptance.
