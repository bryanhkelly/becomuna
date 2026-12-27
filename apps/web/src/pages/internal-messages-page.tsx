import { InternalMessagesPage as InternalMessagesView } from '@becomuna/brentwood/pages';
import { useSearchParams } from 'react-router-dom';
import { InternalMessagesPanel } from '../components/internal-messages-panel.js';

export function InternalMessagesPage() {
  const [searchParams] = useSearchParams();
  const classId = searchParams.get('classId') ?? undefined;
  const threadId = searchParams.get('thread') ?? undefined;
  const personId = searchParams.get('person') ?? undefined;
  return (
    <InternalMessagesView
      frameId="main-content"
      {...(classId ? { allConversationsHref: '/messages' } : {})}
      messages={
        <InternalMessagesPanel
          {...(classId ? { classId } : {})}
          {...(threadId ? { threadId } : {})}
          {...(personId ? { personId } : {})}
        />
      }
    />
  );
}
