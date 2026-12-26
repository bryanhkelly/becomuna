import {
  ClassAnnouncementsPage as ClassAnnouncementsView,
  type ClassAnnouncementDraft,
} from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { commandState, queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { recordPath } from '../lib/record-routes.js';

const limit = 50;

/** A class's announcements: its teachers and organization administrators
 * post and withdraw them; its learners and their guardians read them. */
export function ClassAnnouncementsPage() {
  const { classId = '' } = useParams();
  const { scopeKey } = useSession();
  return (
    <ClassAnnouncements key={`${scopeKey}:${classId}`} classId={classId} />
  );
}

function ClassAnnouncements({ classId }: { classId: string }) {
  const { client, headers, scopeKey } = useScopedSdk();
  const announcements = useSdkQuery(
    `${scopeKey}:class-announcements:${classId}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/classes/{classId}/announcements', {
          headers,
          signal,
          params: { path: { classId }, query: { limit } },
        }),
      ),
  );
  const [draft, setDraft] = useState<ClassAnnouncementDraft>({
    title: '',
    body: '',
  });
  const posting = useSdkMutation<unknown>();
  const withdrawal = useSdkMutation<unknown>();
  const items = announcements.data?.items ?? [];

  return (
    <ClassAnnouncementsView
      frameId="main-content"
      classHref={recordPath({ kind: 'class', classId: classId })}
      canPost={announcements.data?.canPost === true}
      announcements={queryView(
        announcements,
        'Loading announcements.',
        'Announcements could not be loaded.',
      )}
      onRetry={() => void announcements.refetch()}
      incomplete={items.length >= limit}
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
          async (idempotencyKey) =>
            unwrap(
              await client.POST('/api/v1/classes/{classId}/announcements', {
                headers,
                params: { path: { classId } },
                body: {
                  title: draft.title.trim(),
                  body: draft.body.trim(),
                  idempotencyKey,
                },
              }),
            ),
          {
            refresh: [announcements.refetch],
            onAccepted: () => setDraft({ title: '', body: '' }),
          },
        )
      }
      withdrawal={commandState(withdrawal, 'Announcement withdrawn.')}
      onWithdraw={(announcementId) =>
        void withdrawal.execute(
          async () =>
            unwrap(
              await client.POST(
                '/api/v1/class-announcements/{announcementId}/withdraw',
                {
                  headers,
                  params: { path: { announcementId } },
                },
              ),
            ),
          {
            intent: `withdraw-announcement:${announcementId}`,
            refresh: [announcements.refetch],
          },
        )
      }
    />
  );
}
