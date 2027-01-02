# Class tools in the meeting

The product owner approved the teacher, learner and room class screens from pictures ("images approved"). This is the server side.

## Meaningful changes

- A learner raises or lowers a hand in a running class, online or from a phone in the room. Whoever teaches may lower it and cannot raise one. It is not attendance.
- Whoever teaches decides when a question's counts are shown. Until then, or until it closes, learners do not receive them; the room screen receives them only once shown.
- The teacher's read of a running class lists its planned activities with any video they use.
- Migration `0322-class-tools-in-the-meeting` adds one table, one column and three functions and replaces two; it changes no stored row. Rehearsed on a copy of the live database, then applied to primary.

## Verification

- `instruction-delivery.test.ts` covers raising, lowering, refusals, hidden and shown counts and planned activities.
- Fresh, upgraded and compiled databases match.

## Remaining work

- The class pages do not use these yet. Reactions, captions and background blur are later.

## References

- [Full-screen meetings](2027-01-02-full-screen-meetings.md)
- [Classroom Connect](../../../product/CLASSROOM-CONNECT.md)
