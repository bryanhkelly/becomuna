# Staff of one organization see each other in People (0200)

Date: 2026-12-27 UTC. Product owner directed: a teacher who cannot see the site leader "doesn't make any sense".

## Meaningful changes

- Migration `0200-staff-colleagues` replaces `becomuna_auth.my_people` with the same signature and adds an `organization` circle: the people holding a current staff role (administrator, site leader, registrar, teacher, room facilitator, partner administrator) in an organization where the reader holds one.
- It returns names and roles only. Learners, guardians, offered roles and ended roles are not listed, and those people do not receive the circle. No permission is granted: the directory, contact details and person records still need `read_directory`.
- `listMyPeople` names the new circle kind; OpenAPI and the SDK are regenerated.
- The People page shows the circle under My organizations and in Everyone. Where the reader has the full directory, the directory stands for it.

## Verification

- `scenarios/staff_colleagues.sql` checks eight readers: administrator, site leader, teacher, learner, guardian, an offered teacher, a former registrar and a teacher elsewhere. The learning journey integration test and the browser regression cover the teacher's view.
- Exact-revision CI is the acceptance gate; this entry does not claim its result.

## Remaining work

- Release the API, then apply 0200 to primary with the owner's authorization.

## References

- [Forward migration](../../../../packages/database/schema/forward/0200-staff-colleagues.sql)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
