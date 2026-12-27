import { Panel, Stack } from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import {
  useDistributionPartners,
  useOrganizationNames,
  useRevenueShares,
} from '../lib/curriculum-distribution-queries.js';
import { useSession } from '../lib/session.js';
import { CurriculumDistributionRightsPanel } from './curriculum-distribution-rights-panel.js';
import { CurriculumListingProposal } from './curriculum-listing-proposal.js';
import { CurriculumListingsPanel } from './curriculum-listings-panel.js';
import { CurriculumRevenueSharesPanel } from './curriculum-revenue-shares-panel.js';
import { CurriculumSupplierPayablesPanel } from './curriculum-supplier-payables-panel.js';

function useCapabilities(organizationId: string) {
  const { session } = useSession();
  const workspace = session?.workspace;
  const has = (capability: string) =>
    workspace?.organizationId === organizationId &&
    workspace.capabilities.includes(capability);
  return {
    manage: has('manage_organization'),
    catalog: has('write_catalog'),
    readFinance: has('read_finance') || has('write_finance'),
    writeFinance: has('write_finance'),
  };
}

/** Curriculum licensing between suppliers and distributors, inside the
 * organization's Purchasing and licensing workspace: listings, supplier
 * revenue shares and, for suppliers, distribution rights. */
export function CurriculumLicensingSection({
  organizationId,
}: {
  organizationId: string;
}) {
  const can = useCapabilities(organizationId);
  const names = useOrganizationNames(organizationId);
  const partners = useDistributionPartners(organizationId, can.manage);
  const shares = useRevenueShares(
    organizationId,
    can.manage || can.readFinance,
  );
  const partnerList = partners.data ?? [];
  return (
    <Stack>
      {can.manage || can.catalog ? (
        <CurriculumListingsPanel
          organizationId={organizationId}
          names={names}
          canManage={can.manage}
        />
      ) : null}
      {can.manage || can.readFinance ? (
        <CurriculumRevenueSharesPanel
          organizationId={organizationId}
          names={names}
          partners={partnerList}
          canDecide={can.manage && can.writeFinance}
        />
      ) : null}
      {can.manage ? (
        <Panel
          title="Offer your curriculum through a distributor"
          description="Propose a published wholesale offering of your curriculum to a partner organization. The distributor accepts the listing before buyers can request it."
        >
          <p>
            Prices are set and retired on the offering, in the{' '}
            <Link to="/programs">program</Link> it belongs to. Curriculum
            versions and files come from{' '}
            <Link to="/curriculum">Curriculum</Link>. Partner organizations come
            from{' '}
            <Link to={`/organizations/${organizationId}/relationships`}>
              Networks and affiliations
            </Link>
            .
          </p>
          <CurriculumListingProposal
            organizationId={organizationId}
            partners={partnerList}
            names={names}
            shares={shares.data?.items ?? []}
          />
        </Panel>
      ) : null}
      {can.manage ? (
        <CurriculumDistributionRightsPanel
          organizationId={organizationId}
          partners={partnerList}
          names={names}
        />
      ) : null}
    </Stack>
  );
}

/** Supplier payables beside the curriculum orders they come from. */
export function CurriculumPayablesSection({
  organizationId,
}: {
  organizationId: string;
}) {
  const can = useCapabilities(organizationId);
  const names = useOrganizationNames(organizationId);
  if (!can.readFinance) return null;
  return (
    <CurriculumSupplierPayablesPanel
      organizationId={organizationId}
      names={names}
      canReview={can.writeFinance}
    />
  );
}
