import {
  Button,
  PageFrame,
  PageHeader,
  WorkspaceNotice,
} from '@becomuna/brentwood';
import { useNavigate } from 'react-router-dom';

export function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <PageFrame id="main-content" width="reading" tabIndex={-1}>
      <PageHeader
        title="Page not found"
        subtitle="This route is not part of the current application manifest."
      />
      <WorkspaceNotice tone="attention">
        No application content was loaded for this address.
      </WorkspaceNotice>
      <Button type="button" onClick={() => void navigate('/')}>
        Return to workspace
      </Button>
    </PageFrame>
  );
}
