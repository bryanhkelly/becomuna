# Curriculum supplier and distribution screens

## Meaningful changes

Curriculum licensing between a supplier and a distributor now has web screens inside the organization's existing **Purchasing and licensing** workspace (`/organizations/:organizationId/purchasing`). There is no new route or navigation item: the reference application keeps publisher licensing with the marketplace and commerce pages, and Becomuna already names this hub "Purchasing and licensing". No API or database change.

- **Curriculum listings.** A table of the listings this organization supplies or distributes (`listManagedCurriculumListings`), with the curriculum and version, the partner organization by name and linked to its record, the price and a status badge. The distributor can **Accept listing** (`acceptCurriculumDistribution`). Either side can **Withdraw listing** (`withdrawCurriculumListing`). Both actions are confirmed in an `ActionDialog`. People with `manage_organization` or `write_catalog` see the table, and only `manage_organization` can act, as the API requires.
- **Supplier revenue shares.** The table shows both sides' revisions (`listCurriculumRevenueShares`) with the share, term and status. The distributor can accept or reject a proposed revision, and the supplier can withdraw one (`decideCurriculumRevenueShare`). The supplier proposes a share in percent on an accepted relationship to a partner organization (`proposeCurriculumRevenueShare`). Decisions and proposals require `manage_organization` and `write_finance`.
- **Offer your curriculum through a distributor.** The supplier proposes a listing (`proposeCurriculumDistribution`) by choosing:
  - the distributor, from accepted outgoing relationships;
  - a published wholesale offering;
  - one of the offering's current prices;
  - an accepted revenue share with that distributor;
  - optional license and listing end times.

  The panel links to the Catalog, where prices are published and retired (`retireOfferingPrice` already runs from the offering price page), to Curriculum Studio, and to Networks and affiliations.

- **Distribution rights.** The supplier can grant a distributor the right to deliver a curriculum file (`grantCurriculumDistributionRight`) and revoke it by grant ID (`revokeCurriculumDistributionRight`).
- **Supplier payables.** The table appears below Curriculum purchases (`listCurriculumSupplierPayables`). It shows the curriculum, the partner, net collected, the supplier share (and the earned share when they differ) and a status. The selling organization's finance team can:
  - approve a pending payable;
  - reconcile an approved payable after a refund (`reviewCurriculumSupplierPayable`);
  - recalculate a pending payable whose amount changed (`accrueCurriculumSupplierPayable`).

  Suppliers see their earnings read-only.

- **Connected records.** Each supplier payable links to its curriculum order on the same page, and each sold order links back to its payable. Curriculum purchases now name the other organization where the session can read its name, from the marketplace or the person's own organizations. The Purchasing navigation now includes Online sales, where supplier payouts are shown.
- Pure helpers are `lib/curriculum-distribution.ts` (stages) and `lib/curriculum-distribution-input.ts` (input, partners and anchors). Shared reads are in `lib/curriculum-distribution-queries.ts`, and their cache keys are shared between panels.

## Verification

All of these pass in the worktree:

- `tsc --noEmit` for the web application;
- `eslint apps/web --max-warnings 0`;
- `prettier --check`;
- `tests/curriculum-distribution.test.ts` and `tests/curriculum-purchases.test.ts` (14 of 14);
- `architecture:check`, with no new debt;
- `brentwood:check`;
- `docs:check`.

No browser or integration run was made.

## Remaining work

These items need API reads:

- There is no list of distribution-right grants, so revocation takes a grant ID.
- There is no list of course versions. A listing proposal takes the curriculum version ID.
- A managed listing has no offering version or partner name. Retiring a listing's price goes through the Catalog, and partner names fall back to a short identifier.
- No read returns the payment of an organization curriculum order, so a first accrual cannot be started from the web. Recalculation works on existing payables.
- The supplier cannot cancel its own proposed listing before the distributor accepts it.
- None of these records sends a notification.
- The Purchasing and licensing page needs `write_finance`, so a catalog-only manager cannot reach listings.

## References

- [WS-CURRICULUM-MARKETPLACE](../../work/CURRICULUM-MARKETPLACE.md), [Commerce](../../work/COMMERCE.md)
- Brentwood reference: `apps/reference/licensing.tsx` and `licensing-state.ts` (publisher licensing: listings table with row-menu withdraw, `ActionDialog` confirmations, listing form panel), `workspace-navigation.ts` ("Marketplace & commerce"), `curriculum.tsx`, `educator-commerce.tsx`
- CAN OS `e8a513c`: `src/routes/operations.curriculum-marketplace.tsx` (license and publisher wording), `docs/archive/2026-11-fullflow/legacy-specifications/curriculum-marketplace-architecture.md` (licensed access is not redistribution rights). CAN OS has no revenue-share or supplier-payable workflow.
