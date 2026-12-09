# December 9, 2026 — Knowledge-to-Product candidate

## Scope and ownership

Owner explicitly dispatched WS-KNOWLEDGE-TO-PRODUCT. Assignment and acceptance inventory remain in PR #113 at `4d5901a433e1d776c05d98f86e88d70c84cb9d63`. Main baseline `5aeb4a24a72a0da112b8aa56dad4e04635d3a6a1`; scoped candidate PR #117 targets main. No change to STATE.json, other work assignments or migrations. At the original checkpoint, the owner intended to conduct independent review. The coordinator and applicable technical/rights/security authorities have not yet accepted all Stage 0 decisions.

## Meaningful changes

- Foundation: canonical semantic serialization, SHA-256 identities and a candidate speech transport profile.
- Content intelligence: bounded UTF-8 extraction, raw hierarchical locators, bounded chunks, distinct normalized source revision, source/knowledge identity, strict origin and rights checks, versioned enrichment and semantic-review task preparation compatible with existing AiProvider, no automatic tool or provider selection.
- Instruction: version-pinned objectives, coverage, assessment key structure, instruction task, closed speech/guide/assessment/feedback specifications, deterministic escaped private HTML reading and intended transcript candidates.
- AI: two unregistered candidate speech transports using injected fetch, fixed destinations, exact-text request, stock voice configuration, bounded responses, WAV format inspection, normalized uncertainty without retries or fallback, explicit requirement for semantic verification.
- Synthetic fixture: authored practice/assessment example, local-only grant, negative meaning/scope, pinned source-to-specification pipeline, no external calls.

## Native reuse and Stage 0B crosswalk

Source discovery at baseline (source presence is not activation or acceptance):

- Programs routes: authorCurriculum, reviewCurriculum, publishCurriculum, adoptCurriculum, withdrawCurriculum, getClassCurriculum. Reuse the native curriculum manifest and pinning rather than a parallel LMS; verify approval/release separation and exact generated manifest in Stage 4.
- Learning routes: authorAssessmentItem, publishAssessmentItem, authorAssessmentForm, publishAssessmentForm, startFixedAssessment, saveAssessmentResponse, submitFixedAssessment, getClassLearningProgress and completeLearnerActivity. Preserve assessment keys, gradebook and learner history.
- Surveys routes: createSurveyDraft, addSurveyQuestion, publishSurveyVersion, createSurveyCampaign, inviteSurveyRecipient, submitInvitedSurveyResponse. Sensitive survey reporting and suppression not verified. Candidate is optional fixed-choice non-sensitive usefulness feedback only; do not activate reporting without policy acceptance.
- Files routes: beginFileUpload, completeFileUpload, activateFileUpload, createUploadedDocumentVersion and createLearnerCurriculumFileDownload. FileStorage caps declarations at 100 MiB, verifies private storage bytes. Existing media-job-lifecycle is an in-memory transition contract, not a durable execution queue. Reuse existing media lifecycle and provider connections when authorized; no new parallel account registry or queue.
- Existing proposed audio-m4a-v1 and captions-vtt-v1 are not deployed support. Candidate 24 kHz mono PCM WAV transport is for controlled conformance only; canonical normalization/import profile needs approval.

## Verification

Local controlled verification at 6d07337f: exact Git blob hashes checked for the five extraction/identity/chunking source/test files and four speech profile/adapter/source/test files; transpiled those TypeScript files using the locally installed TypeScript compiler (transpileModule) and Node 22.16.0, then ran `node --test apps/api/tests/*.test.js` against that isolated subset. Five tests passed, zero failed. This is not the pinned Node 24 full repository suite or live provider evidence. The local environment lacks the exact installed dependency tree; full Zod-backed fixtures and canonical tests require CI.

CI run 48315090771 passed architecture, docs and clean standalone build, then failed lint at one unnecessary non-null assertion in the new normalization test; corrected the assertion without weakening checks.

CI run 48314699096 (head c13bdda6) passed architecture enforcement and failed only at the documentation-log required-heading check before subsequent verification. Corrected the headings without weakening the check.

PR #117 initial CI run 48311086916 (head 5b9612aa) browser-regression passed; verify failed at cross-module import enforcement. Shared identity moved to foundation. Subsequent candidate revision 799f523a reached the clean standalone build step after architecture enforcement, but that run was cancelled by later changes. Do not infer final CI or unit-test success from those checkpoints.

From an installed checkout:

```sh
npm run test -w @becomuna/api
npx tsx apps/api/tests/knowledge-to-product-evidence.ts > /tmp/knowledge-to-product-evidence.json
npm run architecture:check
npm run docs:check
npm run docs:test
```

The fixture/test emits exact source, extraction, normalization, knowledge, instruction and generation digests. The evidence command generates private HTML reading and intended transcript bytes, not actual narration. Controlled adapter tests use synthetic WAV silence, not live provider output. Verify actual results at the final candidate revision in canonical verify and browser-regression jobs.

## Provisional provider decisions

ElevenLabs and Azure Speech are local transport candidates, not approved vendors. Both document WAV/PCM options; use stock voices and separately validate exact delivery and export rights. The existing OpenAI Speech API models are scheduled for shutdown January 6, 2027; do not build a new dependency on them. Reference documentation is listed below.

## References

- https://elevenlabs.io/docs/api-reference/text-to-speech/convert
- https://elevenlabs.io/docs/eleven-api/guides/how-to/text-to-speech/migrate-from-openai
- https://learn.microsoft.com/en-us/azure/ai-services/speech-service/rest-text-to-speech
- https://developers.openai.com/api/reference/resources/audio/subresources/speech/methods/create

No provider account configuration, voice verification, paid call, region/retention approval or deployment has occurred. Compare open-weight/local alternatives and actual quality/cost before selection.

## Remaining work

- Stage 0A/B: confirm coordinator allocation, technical ownership, cleared synthetic scope, rights/security/privacy approval, actual provider shortlist and media profile. Capacity, comparative make/buy, costs and measured envelope not established.
- Stage 1: plain-text fixture only; PDF/table/image/OCR/transcription extraction not implemented. Controlled evaluator findings are not live semantic quality evidence; no general semantic inference or publication authority. Runtime and canonical CI must be verified.
- Stage 2: no real narration or approved live trial; candidate transport is synchronous and does not implement durable provider receipt reconciliation. Actual playback, transcript comparison, retention, pricing, consent and stock voice evidence required.
- Stage 3: canonical logical model and allocated migration, worker identity, persisted reservation/uncertainty, lease fencing, recovery, clearance and import acceptance outstanding. No primary migration authorized.
- Stage 4: native private draft, human editorial approval and separate release, real learner access/assessment/history and provider substitution outstanding. Candidate contracts deliberately cannot authorize release.
- Stage 5: no four-week benchmark, human-effort baseline or SLA evidence. Do not claim the two-hour target met.

Retain intake and assignment until accepted or explicitly dispositioned. For subsequent integration, follow AGENTS.md and the assignment acceptance gates. The owner explicitly directed incremental integration of the green checkpoint below; no independent review or coordinator acceptance of the complete workstream is recorded.


## Incremental integration checkpoint

Owner-directed PR #117 merged into main at `a795113ed8811ee19c691f12abc3e2397d027637`. Exact candidate `b6c0c0ecd57d40bfeb68667ca951ca79ee67262d` passed both verify and browser-regression in [canonical CI](https://github.com/bryanhkelly/becomuna/actions/runs/48332849907). The CI log confirms the disposable PostgreSQL generation transaction scenario and controlled provider, dialogue, authorization, budget and dispatch tests. Earlier CI and local observations above are historical. The Netlify and Cloudflare preview builds reported failure; no deployment acceptance is claimed.

The backend checkpoint includes five open-weight narration transport configurations (Kokoro, Qwen3-TTS, MOSS-TTS, CosyVoice 3 and VoxCPM2), MOSS-TTSD dialogue transport, ElevenLabs and Azure Speech. The private inference service protocol is implemented on the client side only. Elevated execution admission, pinned request and configuration identities, budget accounting, uncertainty-preserving dispatch, receipt contracts and the inactive restricted database repository are implemented candidates. The SQL scenario uses temporary tables and rolls back; no durable generation schema, registered execution capability, restricted worker commands, actual open-weight inference, live provider conformance or native asset publication is proven.

Owner direction: backend and canonical API/SDK only; defer UI/UX. [Issue #118](https://github.com/bryanhkelly/becomuna/issues/118) tracks canonical logical model, migration and permission allocation. Retain the active assignment in PR #113; do not mark the workstream complete or remove its intake. Continue from main with actual persisted execution, restricted-role isolation, approved inference, Files import, native approval/release and independently verified end-to-end outcomes. Primary migrations, provider activation, spending and deployment require separate authorization.
