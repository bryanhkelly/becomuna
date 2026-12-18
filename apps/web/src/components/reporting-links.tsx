import { Button } from '@becomuna/brentwood';
import { Link } from 'react-router-dom';
import { relevantReports } from '../lib/reporting-catalog.js';
import { useSession } from '../lib/session.js';

/** Contextual report destinations, for page exports that render them. */
export function useReportLinks(
  reportKeys: readonly string[],
  classId?: string,
): { label: string; href: string }[] {
  const { session } = useSession();
  const reports = session
    ? relevantReports(session).filter(
        (report) => report.reader && reportKeys.includes(report.key),
      )
    : [];
  return reports.map((report) => ({
    label: report.title,
    href:
      '/reports/' +
      report.key +
      (classId ? '?classId=' + encodeURIComponent(classId) : ''),
  }));
}

/** Contextual report entry points reuse the same universal catalog and renderer. */
export function ReportingLinks({
  reportKeys,
  classId,
}: {
  reportKeys: readonly string[];
  classId?: string;
}) {
  const { session } = useSession();
  const reports = session
    ? relevantReports(session).filter(
        (report) => report.reader && reportKeys.includes(report.key),
      )
    : [];
  if (!reports.length) return null;
  return (
    <nav className="action-row" aria-label="Related reports">
      {reports.map((report) => (
        <Button asChild key={report.key} variant="outline" size="sm">
          <Link
            to={
              '/reports/' +
              report.key +
              (classId ? '?classId=' + encodeURIComponent(classId) : '')
            }
          >
            {report.title}
          </Link>
        </Button>
      ))}
    </nav>
  );
}
