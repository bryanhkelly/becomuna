import { Button, PageFrame, PageHeader } from '@becomuna/brentwood';
import { Link, useSearchParams } from 'react-router-dom';
import { InternalMessagesPanel } from '../components/internal-messages-panel.js';

export function InternalMessagesPage() {
  const [searchParams] = useSearchParams();
  const classId = searchParams.get('classId') ?? undefined;
  const threadId = searchParams.get('thread') ?? undefined;
  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Workspace"
        title="Messages and discussions"
        subtitle={
          classId
            ? 'Authorized correspondence and collaboration for this Class.'
            : 'Your authorized internal conversations.'
        }
        actions={
          classId ? (
            <Button asChild variant="secondary">
              <Link to="/messages">All conversations</Link>
            </Button>
          ) : undefined
        }
      />
      <InternalMessagesPanel
        {...(classId ? { classId } : {})}
        {...(threadId ? { threadId } : {})}
      />
    </PageFrame>
  );
}
