import {
  ClassAnnouncementsPage as ClassAnnouncementsView,
  type ClassAnnouncementDraft,
} from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useClassAnnouncements } from '../lib/class-announcements.js';
import { formatDateTime } from '../lib/format.js';
import { commandState, queryView } from '../lib/page-state.js';
import { useSession } from '../lib/session.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { recordPath } from '../lib/record-routes.js';

/** A class's announcements at their own address, which notifications open for
 * guardians as well as the class. Its teachers and learners also have them as
 * a tab in the class. */
export function ClassAnnouncementsPage() {
  const { classId = '' } = useParams();
  const { scopeKey } = useSession();
  return (
    <ClassAnnouncements key={`${scopeKey}:${classId}`} classId={classId} />
  );
}

function ClassAnnouncements({ classId }: { classId: string }) {
  const { announcements, items, canPost, incomplete, post, withdraw } =
    useClassAnnouncements(classId);
  const [draft, setDraft] = useState<ClassAnnouncementDraft>({
    title: '',
    body: '',
  });
  const posting = useSdkMutation<unknown>();
  const withdrawal = useSdkMutation<unknown>();

  return (
    <ClassAnnouncementsView
      frameId="main-content"
      classHref={recordPath({ kind: 'class', classId: classId })}
      canPost={canPost}
      announcements={queryView(
        announcements,
        'Loading announcements.',
        'Announcements could not be loaded.',
      )}
      onRetry={() => void announcements.refetch()}
      incomplete={incomplete}
      items={items.map((item) => ({
        id: item.announcementId,
        title: item.title,
        body: item.body,
        detail: `${item.authorName} · ${formatDateTime(item.publishedAt)}`,
        withdrawn: Boolean(item.withdrawnAt),
        canWithdraw: item.canManage,
      }))}
      draft={draft}
      onDraftChange={(next) => {
        setDraft(next);
        posting.reset();
      }}
      post={commandState(posting, 'Announcement posted.')}
      onPost={() =>
        void posting.execute(
          (idempotencyKey) =>
            post({
              title: draft.title.trim(),
              body: draft.body.trim(),
              idempotencyKey,
            }),
          {
            refresh: [announcements.refetch],
            onAccepted: () => setDraft({ title: '', body: '' }),
          },
        )
      }
      withdrawal={commandState(withdrawal, 'Announcement withdrawn.')}
      onWithdraw={(announcementId) =>
        void withdrawal.execute(() => withdraw(announcementId), {
          intent: `withdraw-announcement:${announcementId}`,
          refresh: [announcements.refetch],
        })
      }
    />
  );
}
