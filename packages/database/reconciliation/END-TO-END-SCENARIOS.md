# End-to-end database scenario contract

Database phase only. One canonical schema, one scenario runner, no API or UI dependencies. The previous live scenario library is evidence to reconcile, not a second runtime. Names below are proposed coverage groups, not claims that the five previously executed scenarios have been replayed.

| Journey | End-to-end persisted business evidence | Current coverage / required next proof |
|---|---|---|
| 01 Church workshop | Organization → site → operation → program → deployment → class → enrollment → completion | Core fixture partial; verify publication and actual launch authorization |
| 02 Online independent learning | Account → auth session → self context → class enrollment → course attempt → study session → activity → completion | Core + sessions partial; finish assessment and grade path |
| 03 Teacher-led instruction | Calendar → class session → staff/roster → delivery run → released activity → response → attendance revision → close → verified time | session_completion.sql added; verify actual execution |
| 04 Facilitated / hybrid learning | Room assignment → authorized facilitator → device pairing → learner check-in → assisted response → staff handoff → check-out → closure | Outstanding |
| 05 Formal school | Admission → placement → instruction → assignment → evaluation → grade revision → credit → issued transcript | Outstanding in canonical runner |
| 06 Guardian and registrar | Delegated session context → authorized learner selection → enrollment → conference booking/reschedule/completion → notification | Outstanding |
| 07 Repeat / correction | Prior attempt → outcome → authorization → subsequent attempt → correction and preserved history | Partial repeat evidence; enforce ordering and immutable history |
| 08 Commerce | Obligation → invoice → partial payment → allocation → refund / credit → balance | Partial; verify payment-level limits, refunds and concurrent allocation |
| 09 Sponsored learning | Eligibility → award → cost reservation → benefit consumption → reconciliation → report | Outstanding |
| 10 Professional marketplace | Provider → service request → engagement → delivery → settlement | Outstanding |
| 11 Launch Studio | Qualification → site program selection → staff → brand/website → publish → enrollment enablement | Outstanding |
| 12 Institutional intelligence | Network / geography → authorized evidence → metric observation → issued report → governed disclosure | Outstanding |

## Session management is cross-cutting

Do not conflate authentication sessions, represented-person contexts, Class Sessions, delivery runs, learner study sessions, physical presence, instructional attendance, and verified learning time. Test each lifecycle and its links. Required positive paths: login, delegated switch without impersonation, return to self, shared-device facilitator handoff, concurrent authorized clients, class open/close/cancel, assisted learning, independent study resume, attendance correction, and verified minutes. Required negative paths: revoked/expired credentials, expired delegation, untrusted device, unauthorized cross-class access, post-close live participation, stale context reuse, read-only grant attempting a write, and actor spoofing. Test ordinary non-owner roles; owner inserts establish persistence only, not authorization.

Every journey must demonstrate committed records, reconnected readback, expected denials, historical preservation, and tenant/resource isolation. Test concurrency separately where capacity, money, session switching, and attendance heads are contended. Use synthetic data and deterministic timestamps. Distinguish written, executed, and passed tests; no production-ready claim while security remains incomplete.
