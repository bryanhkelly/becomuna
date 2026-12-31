import {
  Button,
  Panel,
  RecordList,
  RecordRow,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { useClassAnnouncements } from '../lib/class-announcements.js';
import { sendAtError } from '../lib/announcements.js';
import { useDeviceDraftKey } from '../lib/device-draft-key.js';
import { formatDateTime } from '../lib/format.js';
import { localDateTimeInstant } from '../lib/personal-calendar.js';
import { useBrentwoodConfirmation } from '../lib/use-brentwood-confirmation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { AnnouncementReport } from './announcement-report.js';
import { CollectionState } from './collection-state.js';
import { DrawerAction } from './drawer-action.js';
import { MutationNotice } from './mutation-notice.js';
import { OperationForm, formText } from './operation-form.js';
import { TemplatePicker } from './template-picker.js';

/** The announcements tab of a class, for its teachers and its learners. */
export function ClassAnnouncementsPanel({ classId }: { classId: string }) {
  const { announcements, items, canPost, incomplete, post, withdraw } =
    useClassAnnouncements(classId);
  const { session } = useScopedSdk();
  const withdrawal = useSdkMutation<unknown>();
  const draftKey = useDeviceDraftKey('class-announcement');
  const confirmation = useBrentwoodConfirmation();
  return (
    <Stack>
      {canPost ? (
        <Panel
          title="Post an announcement"
          description="Learners and their guardians are notified in the app, and by email if they chose to receive announcements."
        >
          <OperationForm
            recover={{ key: draftKey(classId), fields: ['title', 'body'] }}
            fields={[
              { name: 'title', label: 'Title', required: true },
              {
                name: 'body',
                label: 'Message',
                type: 'textarea',
                required: true,
              },
              {
                name: 'sendAt',
                label: 'Post at',
                type: 'datetime-local',
                description:
                  "Leave this empty to post it now. The time is in this device's time zone.",
                validate: sendAtError,
              },
            ]}
            before={({ values, update, pending }) => (
              <TemplatePicker
                organizationId={session?.workspace.organizationId ?? undefined}
                disabled={pending}
                written={Boolean(
                  formText(values['title']).trim() ||
                  formText(values['body']).trim(),
                )}
                onPick={(template) => {
                  update('title', template.title);
                  update('body', template.body);
                }}
              />
            )}
            submitLabel="Post announcement"
            successLabel="Announcement saved."
            refresh={[announcements.refetch]}
            onSubmit={(values) =>
              post({
                title: formText(values['title']).trim(),
                body: formText(values['body']).trim(),
                ...(values['sendAt']
                  ? { sendAt: localDateTimeInstant(values['sendAt']) }
                  : {}),
                idempotencyKey: String(values.idempotencyKey),
              })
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
            data: announcements.data ? { complete: !incomplete } : undefined,
          }}
          itemCount={items.length}
          loadingLabel="Loading announcements."
          emptyLabel="No announcements yet"
          incompleteLabel="Only the most recent announcements are shown."
        >
          <RecordList label="Announcements" presentation="plain">
            {items.map((item) => (
              <RecordRow
                key={item.announcementId}
                title={item.title}
                detail={`${item.authorName} · ${item.waiting ? 'Goes out ' : ''}${formatDateTime(item.publishedAt)}`}
                status={
                  item.withdrawnAt ? (
                    <StatusBadge tone="neutral">Withdrawn</StatusBadge>
                  ) : item.waiting ? (
                    <StatusBadge tone="info">Scheduled</StatusBadge>
                  ) : undefined
                }
                actions={
                  item.canManage && !item.withdrawnAt ? (
                    <>
                      {item.waiting ? null : (
                        <DrawerAction
                          label="Delivery"
                          title={item.title}
                          description={`Posted ${formatDateTime(item.publishedAt)}.`}
                        >
                          <AnnouncementReport
                            announcementId={item.announcementId}
                          />
                        </DrawerAction>
                      )}
                      <Button
                        variant="secondary"
                        disabled={withdrawal.pending}
                        onClick={() => {
                          void (async () => {
                            if (
                              await confirmation.ask(
                                item.waiting
                                  ? `Cancel "${item.title}"? It will not be posted.`
                                  : `Withdraw "${item.title}"? It is removed from learners' and guardians' notifications.`,
                              )
                            )
                              await withdrawal.execute(
                                () => withdraw(item.announcementId),
                                {
                                  intent: `withdraw-announcement:${item.announcementId}`,
                                  refresh: [announcements.refetch],
                                },
                              );
                          })();
                        }}
                      >
                        {item.waiting ? 'Cancel' : 'Withdraw'}
                      </Button>
                    </>
                  ) : undefined
                }
              >
                <p>{item.body}</p>
              </RecordRow>
            ))}
          </RecordList>
        </CollectionState>
      </Panel>
    </Stack>
  );
}
