# Classroom Connect

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Coordinate facilitated instruction across presenter, room and learner devices.

## Actors

The session's teacher, instructor or primary facilitator, a substitute for one session, the person in charge of a room, participants and authorized device users.

## Capabilities

Run opening/closure, pairing, classroom display, activity release, responses and device recovery. Supervised rooms add staff duty, learner room presence from the Class roster, handoff and authorized pickup.

A room's primary and backup are people a manager approved for that program, under Teaching on their record. Approval needs a placement, the Room facilitator role and a current clearance someone else verified; nobody approves themself. It ends with the clearance or on the chosen date. For its last 30 days the record says it ends soon and a manager can renew it there. Withdrawing it frees rooms they have not checked in to, and leaves the room they are on duty in until a handover. On duty, they receive and release the learners on that room's roster. This needs migration `0235-room-supervisors`.

## Business rules

A facilitated run requires the authorized checked-in primary. Pairing or device contact does not prove attendance. Room presence is not attendance; the room roster is the current Class enrollment for the session sharing the supervision block's event, visible only to staff assigned to that block. Room staffing, attendance, learner age eligibility and child safeguarding are independent policies; a supervision block does not create a child-custody requirement. A facilitated run opens only for the facilitator who is the checked-in primary on the block for the session's room; the facilitator console establishes the block, assigns eligible staff (current assignment and eligibility decision covering the session) and accepts a checked-in backup's handoff. Activity release and assisted responses preserve actor attribution. Do not create a second meeting/session engine.

In a running class a learner raises a hand from their own place, online or on a phone in the room; whoever teaches may lower it but not raise it. Learners see the hands of people in the video; whoever teaches also sees those in the rooms. A raised hand is not attendance. Poll counts reach learners when whoever teaches shows them or the question closes, and the room screen only when shown. This needs migration `0322-class-tools-in-the-meeting`.

An enrolled learner joins a running online class without a pairing code or a classroom device (migration `0270-online-join-and-learner-record-sharing`). In a blended class the same is offered until a code is entered, because a code means the learner is in the room. While the class runs, Join class on the class page and on the learner's calendar entry joins and opens it in one step; the API names the running session only to a learner who can join it. An online connection reports contact like a classroom device, so staff see the learner as recently seen (migration `0272-join-and-share-reads`).

The running class is one window, the same meeting window every Becomuna video uses. It holds the video, what whoever teaches is showing, and the messages. Whoever teaches also has activities, raised hands, results and attendance there, and can end the class without leaving it. An absence needs a reason and presence does not. A learner who joined with a room's code sees the activity, a hand and the messages, with no camera, microphone or sound. A class without Becomuna video opens the same window, with the way into the other meeting in it. Leaving the window ends the learner's connection; for whoever teaches it does not end the class.

The screen at the front of a room shows what the class is looking at, the people in the video with whoever teaches first, and a code to scan. Opened by whoever teaches, signed in, it joins the class video by itself, only to watch, and everyone in the meeting sees it there as Room screen. Opened from the copied link without signing in, it shows the activities but nobody's video, because learners scan the same code. It plays no sound: that comes from the teacher's own class window, which is often on the same computer.

## Class age designation and safeguarding

Every new Class resolves an explicit age designation: `adult_only` (18+), `minor_only` (under 18), or `all_ages`. Organization defaults and published Program defaults inform Class creation; the resolved designation is persisted on the Class. Do not infer age designation from delivery mode, institution name, credit mode, room coverage or device policy. Existing Classes require explicit reconciliation before enforcement; do not silently label them adult or minor.

Age eligibility uses the canonical operation-scoped learner birth date at the applicable eligibility date. Missing or unverified age requires resolution for age-restricted admission; do not invent an age or expose birth dates to classroom staff. Mixed-age classes resolve safeguarding per learner at the time of the session, including a learner who turns 18 after admission.

Authorized pickup is a separate, explicit in-person safeguarding policy applicable only to minors. Adult learners may leave voluntarily, whether attendance is recorded or not. They never require a guardian, collector, release approval or staff checkout before instructional closure. Online attendance is not physical custody. Unknown age in a safeguarding workflow requires authorized review, never automatic minor/adult inference or a physical restriction on an adult. Staff duty and device policies remain separate. Enforce these distinctions in canonical database commands, API projections, SDK and UI, including ordinary departure, authorized pickup and run closure. No parallel classroom engine.

Implementation status: adult voluntary departure is enforced in duty check-out and run closure from the canonical operation-scoped birth date (migration `0103-classroom-adult-departure`, applied to primary; see the [December 17 coordination reset](../development/log/2026-12/2026-12-17-coordination-reset.md)). Safe pickup (migration `0116-classroom-safe-pickup`, applied to primary on 2026-12-17): the room roster states whether each learner may leave on their own (a verified adult) or requires release, room check-out is refused for anyone who is not a verified adult, and supervising staff release such a learner only to a collector the canonical read verifies (no collectors under a custody hold). Class age designation (migration `0119-class-age-policy`, applied to primary on 2026-12-18): a Class manager sets 18+, under 18 or all ages and whether authorized pickup is required. Enrollment refuses a learner the designation does not admit, including an unknown birth date for an age-restricted Class, on every enrollment path. A designation that current enrollments do not satisfy is refused. A minor enrolled only in Classes designated without pickup may leave the room on their own; otherwise a minor is released to an authorized collector. A Class with no designation keeps the earlier rules. Defaults at Class creation and reconciliation of existing Classes are not yet implemented; see the active work record.

Site devices and online video (migrations `0133-site-device-administration` and `0132-native-livekit-media`, not yet applied to primary): a site device manager (`manage_devices`, granted to organization administrators and site leaders) registers a classroom device in Site settings, suspends, reactivates or retires it, and revises the site device policy against its current revision. Suspending or retiring a device ends its open connections; retirement is final. A registered device pairs only by proving the device key it was registered with, so a copied device id is not enough. Every organization has Becomuna-hosted online video once the platform's LiveKit settings are present; an organization manager can turn it off and on again (migration `0319-video-for-everyone`). A Class Session's assigned teacher or a delivery manager then adds or removes online video for the session; an online session holds one current meeting, native or external. Participants receive a short-lived join credential from the canonical API; a media connection is not attendance, and turning video off for the organization closes every room. Closing a room in Becomuna also closes it at LiveKit (migration `0168-native-media-enforcement`): when online video is removed, the organization turns video off or the session's or event's calendar entry is cancelled, the restricted realtime worker ends the provider room within seconds, and it disconnects anyone whose connection was revoked while the room stays open. Until the worker reaches LiveKit, the work stays queued and is retried with backoff. An organization manager sees this month's participant minutes of hosted video (migration `0170-native-media-usage`, measured from provider joins and leaves in UTC months) and may set a monthly limit: from 80% of it the settings show a warning, and once it is reached new joins are refused while people already connected stay connected. A Class Session's assigned teacher or a delivery manager can record themselves (camera, microphone and shared screen, never the learners) in its online video while the session is in progress (migration `0174-native-meeting-recording`, registered, not applied to primary), in the workspace they selected; enrolled learners in the session see who is being recorded. Only the people who may record list and download its recordings, which are stored privately and deleted 90 days after they end. Recording the whole session, learners included, is not offered until a consent rule for minors exists.

## One class in several rooms

A class session can reserve rooms at several sites (migration `0306-classroom-connect-rooms`). It needs no built-in video: the call is an outside meeting link, and the page never claims that a room is on it.

- **People.** Whoever may schedule the class puts one or more people in charge of each room, replaces them, also while the session runs, and puts a substitute in place of its teacher. A person in charge of a room has a place in the program and a role that runs rooms or teaches. Where a minor is expected they also need the approval as room supervisor above. Room duty, check-in and pickup of a supervised session are unchanged and stay separate. A substitute gets one session and neither the class nor its grades.
- **Learners.** A learner is in one of the rooms or online. A later session keeps the last place. Whoever leads the session sees all of them; a person in charge sees only their own room, from one day before the session until two days after, and only while they may still run it. Somebody who only schedules sees numbers of places, and names and marks only where they already may.
- **Room status.** Connection, equipment and calls for help are what a person in the room reported, shown with name and time, and marked as old after 15 minutes. "Here now" means their page made contact in the last 90 seconds.
- **Attendance.** The teacher of the session records anyone's, a person in charge that of their room. Nobody is marked by a device or a place.
- **Recovery.** Marks made without a connection wait on that device and are sent once. A session that was never opened is recorded within 14 days by whoever led it, except a supervised one.
- **Comparison.** The teachers of a class compare its rooms from the latest 40 finished sessions. A grade counts only where they may open that learner's grades.

## Lifecycle

Schedule occurrence, plan activities from the adopted curriculum, rehearse authorized video, start run, open pairing, present synchronized media, release activity, collect responses, disconnect/close, finish run.

## Authorization

Resource and run membership, authorized staff and scoped device connections; conceal unauthorized resources. Site device administration requires `manage_devices` for the device's site. Turning online video off or on requires `manage_organization`; provisioning requires session staff, a current Class staff assignment or `manage_delivery`.

## Dependencies

Learning, scheduling, attendance and communications.

## Implementation

- [instruction module](../../apps/api/src/modules/instruction)
- [resources module: native media](../../apps/api/src/modules/resources/native-media-routes.ts)
- [WS-03 detailed consumer contract](../api/workstreams/ws-03/consumer-contract.md)
- [Generated OpenAPI](../../packages/contracts/openapi/openapi.json) and [SDK](../../packages/sdk).

## Acceptance

Start with [instruction-delivery integration scenarios](../../apps/api/tests/integration/instruction-delivery.test.ts), [rooms](../../apps/api/tests/integration/classroom-connect-rooms.test.ts), [substitutes](../../apps/api/tests/integration/session-substitutes.test.ts), the [business scenario index](../scenarios/README.md) and relevant canonical database scenarios. Verify actual business outcomes, denied operations, persisted readback, replay/corrections and applicable browser workflows. Use the existing capability registry for evidence status.

## Limitations

Verify projector recovery and actual attendance commands; the historical Classroom Connect branch ancestry alone is insufficient. Review [active development state](../development/STATE.json) and the [WS-CLASSROOM-CONNECT traceability](../development/work/CLASSROOM-CONNECT.md) before assigning work.
