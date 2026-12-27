import { Link as TextLink, Notice } from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import {
  useAffiliations,
  useOrganizationInvoices,
} from '../lib/organization-queries.js';
import {
  organizationSectionPath,
  waitingPartners,
  type OrganizationAccess,
} from '../lib/organization-sections.js';

/** What in the organization waits on this person, with where to do it. */
export function OrganizationAttention({
  organizationId,
  access,
}: {
  organizationId: string;
  access: OrganizationAccess;
}) {
  const affiliations = useAffiliations(organizationId);
  const invoices = useOrganizationInvoices(
    organizationId,
    undefined,
    access.invoices,
  );
  const partners = access.manage
    ? waitingPartners(affiliations.data?.items ?? [], organizationId).length
    : 0;
  const owed = (invoices.data?.items ?? []).filter(
    (invoice) =>
      invoice.payerOrganizationId === organizationId &&
      invoice.issuedAt &&
      Number(invoice.outstanding) > 0,
  ).length;
  const tasks = [
    ...(partners
      ? [
          {
            id: 'partners',
            href: organizationSectionPath(organizationId, 'partners'),
            text: `${partners} ${partners === 1 ? 'relationship' : 'relationships'} to accept`,
          },
        ]
      : []),
    ...(owed
      ? [
          {
            id: 'invoices',
            href: organizationSectionPath(organizationId, 'finance'),
            text: `${owed} unpaid ${owed === 1 ? 'invoice' : 'invoices'} to pay`,
          },
        ]
      : []),
  ];
  return tasks.length ? (
    <Notice tone="attention">
      <strong>Needs attention: </strong>
      {tasks.map((task, index) => (
        <span key={task.id}>
          {index ? ', ' : ''}
          <TextLink asChild>
            <Link to={task.href}>{task.text}</Link>
          </TextLink>
        </span>
      ))}
      .
    </Notice>
  ) : null;
}
