import {
  EmptyState,
  WorkspacePanel,
  WorkspaceShell,
} from '@becomuna/brentwood';
import { Link } from 'react-router-dom';

const packages = [
  [
    'A02-01',
    'Program catalog',
    '/catalog',
    'Browse scoped programs and offering versions; publish with accepted authority.',
  ],
  [
    'A02-02',
    'Curriculum Studio',
    '/curriculum',
    'Asset rights, authoring, review, publication, adoption, and withdrawal.',
  ],
  [
    'A02-03',
    'Tracks and supplements',
    '/curriculum',
    'Publish approved local supplements and Class instructional tracks.',
  ],
  [
    'A02-04',
    'Program deployment',
    '/deployments',
    'Deploy verified offering versions and inspect local operating records.',
  ],
  [
    'A02-05',
    'Native Classes',
    '/classes',
    'Place and inspect one native Class model for credit and noncredit participation.',
  ],
  [
    'A02-06',
    'Registration and consent',
    '/classes',
    'Set registration and publish a versioned consent policy on a Class.',
  ],
  [
    'A02-07',
    'Admissions',
    '/enrollments',
    'Submit and decide applications, then establish authoritative placement.',
  ],
  [
    'A02-08',
    'Capacity and waitlist',
    '/enrollments',
    'Hold, claim, release, waitlist, and recover from API conflicts.',
  ],
  [
    'A02-09',
    'Transfer, repeat, cohorts',
    '/enrollments',
    'Preserve source lineage, separate attempts, and cohort relationships.',
  ],
  [
    'A02-10',
    'Roster readiness',
    '/classes',
    'Read actual roster, curriculum, and registration projections only.',
  ],
  [
    'A02-11',
    'Completion policy',
    '/completion',
    'Publish and adopt exact policy versions without recording completion.',
  ],
  [
    'A02-12',
    'Lifecycle navigation',
    '/catalog',
    'Use canonical IDs and owner routes across the APP product surface.',
  ],
] as const;

export function OverviewPage() {
  return (
    <WorkspaceShell
      eyebrow="APP-02"
      title="Programs, curriculum, Classes, and enrollment"
      subtitle="A shared operational workspace over canonical generated SDK contracts."
      width="wide"
    >
      <div className="package-grid">
        {packages.map(([id, title, href, description]) => (
          <Link key={id} className="package-link" to={href}>
            <span>{id}</span>
            <strong>{title}</strong>
            <p>{description}</p>
            <span className="package-cta">Open workspace</span>
          </Link>
        ))}
      </div>
      <div className="handoff-band">
        <WorkspacePanel
          title="Owner boundaries"
          description="Missing contracts are explicit handoffs, never local success states."
        >
          <EmptyState
            title="Adjacent product ownership"
            description="APP-01 owns institutional records; APP-03 learner self-service; APP-04 staffing and schedules; APP-05 launch qualification and publication; APP-06 specialized family intake and SIS; APP-07 funding, licensing, and benefits; APP-08 reporting."
          />
        </WorkspacePanel>
      </div>
    </WorkspaceShell>
  );
}
