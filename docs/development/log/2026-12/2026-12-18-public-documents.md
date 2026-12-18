# December 18, 2026 — Privacy, terms and help pages

The product owner asked for the sign-in page's footer links with boilerplate content and terms.

## Meaningful changes

- `/privacy`, `/terms` and `/help` render Brentwood `DocumentPage`, signed in or out ([page](../../../../apps/web/src/pages/public-document-page.tsx)). `public-document-page.tsx` is recorded `canonical` in `apps/web/page-compositions.json`.
- The text is in [public documents](../../../../apps/web/src/content/public-documents.ts):
  - **Privacy notice:** who it covers, what is collected, how it is used, sharing, learners under 18, retention, choices, changes and contact. It describes what the product does: hashed passwords, sign-in devices, the person's own activity, email for codes and notices, and organizations as responsible for their records.
  - **Terms of use:** accounts, sites, acceptable use, content, suspension, availability and liability, and changes.
  - **Help with your account:** signing in, email codes, forgotten passwords, invitations, creating a site and getting more help.
- The sign-in and site sign-up pages show **Privacy**, **Terms** and **Help** in an "Account help" navigation. Each document links to the other two and back.
- The three routes are classified `public` in the activity route policy, so visits are not collected.
- Brentwood is pinned to `60f212d`, which adds `DocumentPage`.

## Verification

- `typecheck`, `lint`, `format`, `brentwood:check`, `brentwood:pages`, `brentwood:test`, `brentwood:audit`, `architecture:check`, `docs:check` and the web unit tests pass.
- The full browser regression passes locally: 10 personas, 159 persona-route checks. It now follows **Privacy** from the sign-in page, then **Terms of use**, **Help with your account** and **Back to sign in**, and checks the layout at 390 and 1280 px.

## Limitations

- The text is boilerplate and has not had legal review. Replace it with reviewed policy, and change its `updated` date, before a public launch.
- The policy says a person must be an adult to create a site, but the sign-up form does not ask them to confirm it.
- There is no contact address; the documents direct people to their organization's administrator.

## Remaining work

- Legal review of the privacy notice and terms, and a support contact address.

## References

- [Site sign-up](2026-12-18-site-signup.md)
- Brentwood `docs/development/log/2026-12/2026-12-18-document-page.md`
