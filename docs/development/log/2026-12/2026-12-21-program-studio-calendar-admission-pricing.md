# Program Studio steps 5-7: Calendar, Admission and Pricing (0166, 0167)

Date: 2026-12-21. Continues the product owner's assignment to finish Program Studio ("finish the entire experience"), in studio order after [step 4](2026-12-21-program-studio-rules.md). A program follows its own calendar or one of its organization's academic years (the existing `academic_years`, their `academic_terms` and the operation's `operation_closures`); other calendars, such as a district's that the organization does not run, are not offered yet.

## Meaningful changes

- **Calendar (`0166-program-calendar`).**
  - `program_version_settings` gains the start date and either an end date or ongoing with a review date, the calendar source and academic year, the meeting pattern (weekly on set days, every open day, an intensive block, one meeting, or self-paced), meeting times and time zone, the delivery mode (Becomuna's class delivery modes, with days on site and supervision for blended programs) and the site, which must belong to the organization.
  - `program_version_calendar_dates`: terms, closures and key dates the program adds, at most sixty, frozen once the version leaves draft. A program that follows an academic year shows that year's terms and its operation's closures.
  - `program_calendar_choices` lists the organization's sites, its operations' academic years and the time zones; `set_program_calendar` saves the step. Blueprint keys `end`, `calendarSource`, `delivery`, `pattern` and `onsiteSupervised` are honoured.
  - Sessions are not generated here; classes generate them from the calendar and pattern later.
- **Admission and pricing (`0167-program-admission-pricing`).**
  - Admission: direct registration, application, invitation or a sponsored cohort; the whole program or drop-in; capacity with an optional waitlist (which needs a capacity); family enrollment; registration windows with an optional late registration (`program_version_registration_windows`, at most ten, frozen once the version leaves draft). Guardian consent is not an admission choice: it follows from the audience.
  - Pricing: free, tuition, per session, subscription or sponsored; priced models carry an amount and currency, a subscription its billing interval; a program that is not free has a refund policy, and custom refunds their terms; funding sources families may use (ESAs, 21st CCLC, workforce funds, child care subsidies, scholarships, employers).
  - `set_program_admission` and `set_program_pricing` save the steps.
- **API.** `GET …/program-calendar-choices`, `PUT …/program-versions/{programVersionId}/calendar`, `…/admission` and `…/pricing`; settings, options and step progress extended. Contracts and SDK regenerated.
- **Brentwood.** Program Studio's Calendar, Admission and Pricing steps, with stories, promoted.
- **Web.** Saving Rules moves on to Calendar, then Admission, then Pricing; each step saves through its command.

## Verification

- Main `9df6e0f4`: `verify` and `browser-regression` passed (run 50936454541, 2026-12-22). The browser regression saves Rules, Calendar, Admission and Pricing as the platform administrator and reads the answers back after a reload.
- Earlier runs on the branch found three test faults, all fixed before main: formatting, a closure fixture without its calendar event, a segmented control looked up as a radio group, and pricing refusals sent with duplicate funding sources (which the schema refuses first).
- Locally: API and web typecheck, lint, build, web tests and the Brentwood checks.

## Remaining work

- Apply 0165-0167 to primary, which needs the owner's separate authorization.
- Steps 8-10: Website, Review (derived requirements, notices and acknowledgements) and Publish (publish, open registration and go live).
- Adopting calendars the organization does not run, such as a district's.

## References

- [Work record](../../work/PROGRAM-CONFIGURATION.md)
- [Specification](../../intake/program-configuration/SPEC.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Calendar migration](../../../../packages/database/schema/forward/0166-program-calendar.sql)
- [Admission and pricing migration](../../../../packages/database/schema/forward/0167-program-admission-pricing.sql)
