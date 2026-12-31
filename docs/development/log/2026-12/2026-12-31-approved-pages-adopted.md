# The approved pages in use

Date: 2026-12-31. The product owner approved the Documents, work queue, program and My Learning pages in Brentwood, with small additions to five others. This puts them to use for release ten. Based on `fdd6244de` (migration 0316).

## Meaningful changes

- Documents, the Work queue and the program page render their own Brentwood pages. The ones assembled from the directory page are gone.
- Documents opens one file with its facts, versions, a new version and a summary where that is allowed. Its search keeps the cursor while results change.
- The Work queue counts overdue, due today, upcoming and waiting work above the list. The kind of work is its own line.
- My Learning opens with the one task that cannot wait, and counts every class.
- The program page says how to join: open registration, apply first, approval needed or by invitation. A class has a register link only for someone who may register. A guardian who chose a child sees the child's next step.
- Receipts and invoices offer a message about them when there is someone to write to. Site settings have Related records and History as sections; the old `?history=open` address still works. Program Studio says when it brought back a draft. The session page asks for a reason only for an absent or excused learner, in the page's own box.
- A receipt with nothing paid says "USD 0.00". It said "Free".
- A file's size reads the same in the list and in its versions.

No migration and no API change.

The Brentwood pin moves from `d4d7a8d4` to `fb235a0f`, whose GitHub run [53042384941](https://github.com/bryanhkelly/brentwood/actions/runs/53042384941) succeeded. It carries these pages and the Ask session's screens, which that session puts to use.

## Verification

The archive was built again from the pinned commit as the dependency document describes. Its SHA-256 is the one the run's `candidate` job printed: `2cb8a12d751ada77aac8f1579507fcc5453d09fb130de9d57f760cc4a5e49141`. The pages were looked at with an archive of `45df916e`, which differs from it only in the revision named in `catalog.json`.

Each page was opened in the production build against the API and a disposable database at 1280 and 390 pixels, without sideways scrolling: Documents as a learner and as staff, the queue as a registrar and as a teacher, the program page under all four policies, My Learning with overdue work, a receipt, an organization's invoice, both site settings sections, a restored draft and an absence with its reason box. The invoice was seen without the message link, because the server named nobody to write to.

Unit tests cover the four ways to join, the next task, the queue counts and the Documents page. The browser regression script follows the new headings; the full browser suite was not run here.

## Remaining work

- "Asked of you" on Documents stays out: no source lists exactly which files a person still has to send.
- The program page has no instructor, and no description for a program without a live public page. Both need a new read.
- In Brentwood: "1 seats" and "0 scheduled sessions" on class cards, and on the session page the raw state, class id and participant id.

## References

- [Learning and instruction](../../../product/LEARNING-AND-INSTRUCTION.md)
- [Programs and enrollment](../../../product/PROGRAMS-AND-ENROLLMENT.md)
- [Brentwood dependency](../../../setup/brentwood-dependency.md)
