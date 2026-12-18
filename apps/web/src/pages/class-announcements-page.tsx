import {
  Button,
  PageFrame,
  PageHeader,
  Panel,
  RecordList,
  RecordRow,
  StatusBadge,
} from '@becomuna/brentwood';
import { Link, useParams } from 'react-router-dom';
import { CollectionState } from '../components/collection-state.js';
import { MutationNotice } from '../components/mutation-notice.js';
import { OperationForm, formText } from '../components/operation-form.js';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useBrentwoodConfirmation } from '../lib/use-brentwood-confirmation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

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
          params: { path: { classId }, query: { limit: 50 } },
        }),
      ),
  );
  const withdrawal = useSdkMutation<unknown>();
  const confirmation = useBrentwoodConfirmation();
  const canPost = announcements.data?.canPost === true;

  async function withdraw(item: { announcementId: string; title: string }) {
    if (
      !(await confirmation.ask(
        `Withdraw "${item.title}"? It is removed from learners' and guardians' notifications.`,
      ))
    ) {
      return;
    }
    await withdrawal.execute(
      async () =>
        unwrap(
          await client.POST(
            '/api/v1/class-announcements/{announcementId}/withdraw',
            {
              headers,
              params: { path: { announcementId: item.announcementId } },
            },
          ),
        ),
      {
        intent: `withdraw-announcement:${item.announcementId}`,
        refresh: [announcements.refetch],
      },
    );
  }

  return (
    <PageFrame id="main-content" width="wide" tabIndex={-1}>
      <PageHeader
        eyebrow="Communications"
        title="Class announcements"
        subtitle={
          canPost
            ? 'Announcements reach the class’s learners and the guardians who follow their learning.'
            : 'Announcements from this class’s teachers.'
        }
      />
      <Link to={`/classes/${encodeURIComponent(classId)}`}>Back to class</Link>
      {canPost ? (
        <Panel
          title="Post an announcement"
          description="Learners and their guardians are notified in the app, and by email if they chose to receive announcements."
        >
          <OperationForm
            fields={[
              { name: 'title', label: 'Title', required: true },
              {
                name: 'body',
                label: 'Message',
                type: 'textarea',
                required: true,
              },
            ]}
            submitLabel="Post announcement"
            successLabel="Announcement posted."
            refresh={[announcements.refetch]}
            onSubmit={async (values) =>
              unwrap(
                await client.POST('/api/v1/classes/{classId}/announcements', {
                  headers,
                  params: { path: { classId } },
                  body: {
                    title: formText(values['title']).trim(),
                    body: formText(values['body']).trim(),
                    idempotencyKey: values.idempotencyKey,
                  },
                }),
              )
            }
          />
        </Panel>
      ) : null}
      <Panel title="Announcements">
        <MutationNotice
          error={withdrawal.error}
          refreshError={withdrawal.refreshError}
          accepted={withdrawal.accepted ? 'Announcement withdrawn.' : undefined}
        />
        <CollectionState
          query={{
            ...announcements,
            data: announcements.data ? { complete: true } : undefined,
          }}
          itemCount={announcements.data?.items.length ?? 0}
          loadingLabel="Loading announcements."
          emptyLabel="No announcements yet"
          incompleteLabel="Only the 50 most recent announcements are shown."
        >
          <RecordList label="Announcements" presentation="plain">
            {announcements.data?.items.map((item) => (
              <RecordRow
                key={item.announcementId}
                title={item.title}
                detail={`${item.authorName} · ${formatDateTime(item.publishedAt)}`}
                status={
                  item.withdrawnAt ? (
                    <StatusBadge tone="neutral">Withdrawn</StatusBadge>
                  ) : undefined
                }
                actions={
                  item.canManage && !item.withdrawnAt ? (
                    <Button
                      variant="secondary"
                      disabled={withdrawal.pending}
                      onClick={() => void withdraw(item)}
                    >
                      Withdraw
                    </Button>
                  ) : undefined
                }
              >
                <p>{item.body}</p>
              </RecordRow>
            ))}
          </RecordList>
        </CollectionState>
      </Panel>
    </PageFrame>
  );
}
