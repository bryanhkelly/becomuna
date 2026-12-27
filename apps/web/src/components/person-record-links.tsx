import { Link } from 'react-router-dom';
import {
  institutionalScopeLink,
  personRecordLinks,
  type PersonRecordLink,
} from '../lib/person-record-links.js';

export function RecordLinks({
  links,
  label,
}: {
  links: readonly PersonRecordLink[];
  label: string;
}) {
  if (!links.length) return null;
  return (
    <nav className="institutional-navigation" aria-label={label}>
      {links.map((link) => (
        <Link key={link.href} to={link.href}>
          {link.label}
        </Link>
      ))}
    </nav>
  );
}

export function ScopeRecordLink({
  organizationId,
  scopeKind,
  scopeId,
  children,
}: {
  organizationId: string;
  scopeKind: string;
  scopeId: string | null;
  children: string;
}) {
  if (!scopeId) return children;
  const link = institutionalScopeLink({ organizationId, scopeKind, scopeId });
  return link ? <Link to={link.href}>{children}</Link> : children;
}

export function PersonRecordLinks({
  personId,
  classId,
  organizationId,
  label,
}: {
  personId: string;
  classId?: string;
  /** From `usePersonPageOrganization`; opens the person's page when present. */
  organizationId?: string | undefined;
  label: string;
}) {
  return (
    <RecordLinks
      label={label}
      links={personRecordLinks({
        personId,
        ...(classId ? { classId } : {}),
        ...(organizationId ? { organizationId } : {}),
      })}
    />
  );
}
