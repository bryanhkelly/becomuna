import { PageFrame, PageHeader } from '@becomuna/brentwood';
import { NotificationsPanel } from '../components/notifications-panel.js';

export function NotificationsPage() {
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader eyebrow="Workspace" title="Notifications" />
      <NotificationsPanel />
    </PageFrame>
  );
}
