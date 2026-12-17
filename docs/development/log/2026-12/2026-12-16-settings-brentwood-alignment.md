# Settings composition follows Brentwood

## Meaningful changes

WS-PRODUCT-COHESION at `8f8ad72f9d4ef6edb4375c2e554b6f48ffef9366`. The application settings directory, hash index and workspace-navigation copies of personal, organization and site settings are removed. Those were an application layout. Brentwood account settings use `AccountSettingsDirectory` and `AccountPageNavigation`, and organization settings use `InstitutionalSettingsPage`. Those components are on Brentwood main and are absent from the pinned consumer archive `43da2de43d866bad98afcf37dff258b1252bc05d` (design-system run 47613270090, tree `2cebc62`). Becomuna does not copy their markup.

Personal settings stay on `/me/settings`, opened from the account menu. The page shows the account, the current session under Sign-in and security, appearance and communication choices, and the professional profile. Organization settings show the read-only organization profile and its sites. Site settings keep the website and Launch Studio link names and the existing site commands. Contact email and organization time zone remain read-only because there is no canonical write.

## Verification

`apps/web` typecheck passed. ESLint passed on the changed web files. `tsx --test` passed `tests/settings-catalog.test.ts`, `tests/institutional-administration.test.ts`, `tests/authentication-foundation.test.ts` and `tests/workspace-routes.test.tsx`. Browser regression was not run locally.

## Remaining work

Promotion of the Brentwood settings pages waits for a new approved consumer artifact. Organization contact email and time zone still have no canonical write. Browser regression remains the check for the website and Launch Studio labels.

## References

- [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md)
- [Brentwood dependency evidence](../../../setup/brentwood-dependency.md)
