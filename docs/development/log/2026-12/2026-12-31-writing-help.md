# Help with writing

AI drafts inside the forms staff already use. Migration `0305-writing-help`, not applied to primary.

## Meaningful changes

- **One way to ask.** A teacher in a lesson plan, a program author in Program Studio, whoever manages a site in Website and brand, and whoever uploaded a document in Documents ask for a draft in the same way. It stands beside their own text, says what it was based on and what to check, and fills the form only when they put it there. Nothing is saved or published by it.
- **One way to a provider.** Launch Studio's assistant and writing help run through one shared runner on the existing job gateway, with the provider set for the server. A refusal by the provider is now told apart from an unfinished answer.
- **People stay out.** A text with the full name of a learner, applicant, enquirer or their family is refused before anything is sent, and Launch Studio does the same. Contact details and identity numbers are taken out. What a lesson plan says for learners who need more help is never sent.
- **Limits.** One draft at a time, 40 a day for a person and 200 for an organization, held by the database.
- **Honest without it.** Without a provider, with the day used up, after a refusal, an unusable answer or a lost connection, the screen says which it is and shows no draft.

The durable runs of migration 0074 are not used: admitting one needs a provider connection, budget and rights grant for each organization and a worker login that no environment has.

## Order of release

`0303` adds one table and functions, replaces nothing and changes no existing row. It goes to primary before the API release, which needs it.

## Verification

- `writing-help.test.ts` runs through the API as the restricted role with a scripted provider: drafts for a lesson plan, a new and a saved program, website text and a Word document; the same request again; a learner's name in a note and in a document; every way of failing; no provider. Each operation has an accepted request, and a refused one for a learner, a teacher outside their own work and nobody signed in.
- `writing_help.sql` covers names in other order, case and punctuation, another organization, one draft at a time, a request left behind, the daily limit for a person, and that the restricted role cannot read the table. The limit of 200 for an organization has no test of its own.
- `launch-conversation.test.ts` also covers a message that names a learner and one written earlier.
- Passed: formatting, whole lint, typecheck, `sdk:prepare`, `db:verify`, `db:apply`, `migrations:check`, `architecture:check`, `features:check`, `brentwood:check`, `brentwood:pages`, all web, API and SDK unit tests, the web build, and the integration files for launch conversations, teaching follow-up and program configuration.
- `docs:check` reports one error: `STATE.json` still names 0303 as the next id, which the integration owner updates.
- Not run: the whole integration suite, the whole scenario runner and the browser suite. The placement in Program Studio and the website studio has no component test.

## Remaining work

- No provider key is set in production, so every screen says that AI is not turned on. No draft has been made by a real provider, and nobody has judged the quality of one.
- A first name alone, a nickname or a description without a name is not recognized. The person confirms that nothing is about a learner.
- A PDF, a presentation and a spreadsheet are not read.
- Drafts are kept with the request and nobody has decided for how long.
- The browser suite has no journey for writing help, and nobody has looked at it in a browser.
- Brentwood has no pattern for a draft beside someone's own text, and no slot for it inside a Program Studio step or the website studio, so it stands under the page there.
- Not built, because learner data may not go to a provider: summaries of applications, help from a learner's own record and finding learners who need support. Explaining figures waits for a rule on small groups; none exists.

## References

- [AI execution contracts](../../../engineering/AI-EXECUTION.md#writing-help)
- [Runtime configuration](../../../api/foundation/RUNTIME-CONFIGURATION.md)
- [Learning and instruction](../../../product/LEARNING-AND-INSTRUCTION.md)
- [Programs and enrollment](../../../product/PROGRAMS-AND-ENROLLMENT.md)
- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
