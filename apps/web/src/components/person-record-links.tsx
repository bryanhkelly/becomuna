import { Link } from 'react-router-dom';
import {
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

export function PersonRecordLinks({
  personId,
  classId,
  label,
}: {
  personId: string;
  classId?: string;
  label: string;
}) {
  return (
    <RecordLinks
      label={label}
      links={personRecordLinks(classId ? { personId, classId } : { personId })}
    />
  );
}
