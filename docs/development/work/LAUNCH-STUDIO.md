# WS-LAUNCH-STUDIO: Launch Studio completion and integration

Read [AGENTS.md](../../../AGENTS.md), [STATE.json](../STATE.json) and [coordination](../README.md). Explicit owner dispatch authorizes bounded implementation, not primary mutation or deployment. Main is the integration target; the coordinator serializes shared changes and migration allocation. Continue independent authorized work through documented blockers.

Detailed assignment: [intake](../intake/launch-studio/README.md) and [execution brief](../intake/launch-studio/EXECUTION-BRIEF.md).

## Outcome

Retain the existing work ID and recover draft PR #114 as historical source evidence. Revision 5 intake defines owner-directed end-to-end completion ([milestones](../intake/launch-studio/MILESTONES.md)); the integration owner coordinates across assignments and preserves canonical module ownership. Consume accepted Foundation, canonical renderer, approved portfolio artifact and governed installed template versions. Deliver two institutions (authorized SHCU fixture and contrasting synthetic institution) using the same renderer with no per-tenant code. Prove deterministic manual authoring and existing canonical preview/approval/publication before adding Intelligence. Intelligence acceptance gates AI-assisted authoring, not the manual website slice.

## Acceptance

Upon explicit owner dispatch, recover reusable behavior from #114 and current candidates, not its provisional renderer/schema. Independent recovery and implementation may proceed; dependent activation still requires upstream acceptance. Preserve existing template identity lineages, exact version/asset pinning, scoped authorization, source isolation, truthful public content, preview/publication parity, retries and readback. SC-03, production-built browser evidence and both canonical CI jobs required. No primary mutation or publication.

On acceptance update existing permanent authorities, capability/scenario registers and a uniquely named development-log entry; coordinator retires the accepted spec and intake and removes satisfied dependencies. Source presence and mock success are not acceptance.

## Product owner direction, December 19

Launch Studio returns to the form-based site setup of CAN OS (`6d76c493`, November 20). CAN OS rendered one set of setup modules in two contexts, Launch Studio and School Settings (`src/domain/school-configuration.ts`, `src/routes/settings_.school.$module.tsx`), and both saved through the same canonical site commands (`src/components/launch-studio/EstablishSiteProfileUnified.tsx`). Its only separate store, `launch_studio_drafts`, kept a person's unsaved progress.

- **One set of facts, two ways in.** Launch Studio's form sections and site settings save to the same records through the same commands. Neither mode keeps a second copy of a fact the other can edit.
- **The toggle lives in Launch Studio.** It switches between the form version and the AI-enhanced version, in which Gloo suggests values as structured JSON that a person accepts or edits before saving. The current section conversations (migration `0147`) are the starting point for the AI-enhanced version.
- **Some fields may exist only in the AI-enhanced version.** They may stay in the launch brief.
- **`/site/new` still lands on Launch Studio.**
- **Migration `0148-launch-studio-site-setup`** holds the site facts both modes save. It is on main and was applied to primary on December 19 ([register](../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md), [implementation log](../log/2026-12/2026-12-19-launch-studio-site-setup.md)).
- Sections are Brentwood page exports, extended there first and adopted here.

## Follow-ups, December 19

The product owner asked for every follow-up recommendation, and for site settings to change any Launch Studio item.

- **Shared facts:** accepted assistant answers in Your site and Delivery save to the site's records. The brief shows saved site values for unanswered questions.
- **Progress:** each forms section shows real progress from the site's records.
- **Return links:** website, people and programs offer a link back to Launch Studio.
- **In person or online:** online is guarded while in-person learning spaces exist.
- **Smaller fixes:** a country list; the mode saved in account preferences; forms when the assistant is unavailable.
- **Go-live check:** missing site details block go-live.
- **Site settings:** a Set up and launch panel lists every Launch Studio item with where it is changed.

Migration `0151-launch-studio-shared-facts` is registered and verified on disposable databases. It was applied to primary on 2026-12-19 ([log](../log/2026-12/2026-12-19-primary-0151.md)). Brentwood `baa5869f`. [Implementation log](../log/2026-12/2026-12-19-launch-studio-shared-facts.md).

## Site shortcuts, December 20

The product owner expected `/site/settings` to open their site's settings and `/site/new` to return to an unfinished Launch Studio. Migration `0154-my-sites` adds the read behind both (`GET /api/v1/me/sites`), and the menu gains Site settings. Neither page switches the workspace without the person choosing. Applied to primary on December 20. [Implementation log](../log/2026-12/2026-12-20-site-shortcuts.md).

## Launch approval, December 22

The product owner asked for a screen to approve a site's launch, with platform administrators as the approvers, in both Launch Studio and site settings. Migration `0183-site-launch-approval` removes self-approval and adds the request and decision commands; Launch Studio and site settings show an Approval panel, and platform administrators review requests at `/platform/launch-approvals`. Merged to main on 2026-12-25 and applied to primary on 2026-12-26. `0184-site-launch-approval-reads` corrects the site read and queue order. [Implementation log](../log/2026-12/2026-12-22-site-launch-approval-0179.md).
