import { Button, PageFrame, PageHeader, Panel } from '@becomuna/brentwood';
import { Link, useParams } from 'react-router-dom';

export function InstitutionalSettingsPage() {
  const { organizationId = '' } = useParams();

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        title="Institutional settings"
        subtitle="Manage the institution through its authorized records."
        breadcrumbs={
          <nav aria-label="Breadcrumb">
            <Link to="/organizations">Organizations</Link>
            <span aria-hidden="true"> / </span>
            <Link to={`/organizations/${organizationId}`}>Organization</Link>
            <span aria-hidden="true"> / </span>
            <span aria-current="page">Settings</span>
          </nav>
        }
      />
      <Panel
        title="Organization"
        description="Institutional records and personal communication choices have different authorization boundaries."
      >
        <Button asChild variant="secondary">
          <Link to={`/organizations/${organizationId}`}>
            Manage organization
          </Link>
        </Button>
        <Button asChild variant="ghost">
          <Link to="/me/settings">Personal settings</Link>
        </Button>
      </Panel>
    </PageFrame>
  );
}
