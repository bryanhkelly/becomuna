import { Link } from 'react-router-dom';
import { personRecordLinks } from '../lib/person-record-links.js';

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
    <nav className="institutional-navigation" aria-label={label}>
      {personRecordLinks(classId ? { personId, classId } : { personId }).map(
        (link) => (
          <Link key={link.href} to={link.href}>
            {link.label}
          </Link>
        ),
      )}
    </nav>
  );
}
