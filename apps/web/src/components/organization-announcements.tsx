import {
  Button,
  Combobox,
  DirectoryTable,
  EmptyState,
  Notice,
  Panel,
  Select,
  StatusBadge,
} from '@becomuna/brentwood';
import { useState } from 'react';
import { requestErrorMessage } from '../lib/api-error.js';
import {
  announcementStatus,
  audienceLabels,
  placeOption,
  reachParts,
  readPlace,
  sendAtError,
  sentToText,
  type OrganizationAnnouncement,
} from '../lib/announcements.js';
import { unwrap } from '../lib/api.js';
import { useDeviceDraftKey } from '../lib/device-draft-key.js';
import { formatDateTime } from '../lib/format.js';
import { queryView } from '../lib/page-state.js';
import { localDateTimeInstant } from '../lib/personal-calendar.js';
import { useSdkQuery } from '../lib/query.js';
import { useBrentwoodConfirmation } from '../lib/use-brentwood-confirmation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { AnnouncementReport } from './announcement-report.js';
import { DrawerAction } from './drawer-action.js';
import { MutationNotice } from './mutation-notice.js';
import { formText, OperationForm } from './operation-form.js';
import { Pages } from './organization-campaigns.js';
import { TemplatePicker } from './template-picker.js';

type Audience = OrganizationAnnouncement['audience'];
const audiences = Object.keys(audienceLabels) as Audience[];

/** A class announcement always goes to its learners and their guardians. */
const audienceOf = (values: Readonly<Record<string, unknown>>): Audience =>
  readPlace(values['place'])?.kind === 'class'
    ? 'learners'
    : (audiences.find((item) => item === values['audience']) ?? 'everyone');

/** Announcements to the organization, a site, a program or a class. */
export function OrganizationAnnouncements({
  organizationId,
}: {
  organizationId: string;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const path = { organizationId };
  const [cursor, setCursor] = useState<string>();
  const withdrawal = useSdkMutation<unknown>();
  const confirmation = useBrentwoodConfirmation();
  const draftKey = useDeviceDraftKey('organization-announcement');
  const announcements = useSdkQuery(
    `${scopeKey}:organization-announcements:${organizationId}:${cursor ?? 'first'}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/announcements',
          {
            headers,
            signal,
            params: {
              path,
              query: { limit: 25, ...(cursor ? { cursor } : {}) },
            },
          },
        ),
      ),
  );
  const places = useSdkQuery(
    `${scopeKey}:announcement-places:${organizationId}`,
    async (signal) =>
      unwrap(
        await client.GET(
          '/api/v1/organizations/{organizationId}/announcement-places',
          { headers, signal, params: { path } },
        ),
      ),
  );
  const placeOptions = (places.data?.items ?? []).map(placeOption);

  async function withdraw(item: OrganizationAnnouncement) {
    const waiting = !item.publishedAt;
    if (
      !(await confirmation.ask(
        waiting
          ? `Cancel "${item.title}"? It will not be sent.`
          : `Withdraw "${item.title}"? It is removed from people's notifications. Emails already sent stay in their inbox.`,
      ))
    )
      return;
    const params = { path: { announcementId: item.announcementId } };
    await withdrawal.execute(
      async () =>
        item.place.kind === 'class'
          ? unwrap(
              await client.POST(
                '/api/v1/class-announcements/{announcementId}/withdraw',
                { headers, params },
              ),
            )
          : unwrap(
              await client.POST(
                '/api/v1/organization-announcements/{announcementId}/withdraw',
                { headers, params },
              ),
            ),
      {
        intent: `withdraw-announcement:${item.announcementId}`,
        refresh: [announcements.refetch],
      },
    );
  }

  return (
    <Panel
      title="Announcements"
      description="People are told in the app, and by email or on their phone if they chose that. For closures and emergencies, use Urgent alerts."
      actions={
        <DrawerAction
          label="New announcement"
          title="New announcement"
          description="Choose who it is for, then send it now or at a time you set."
        >
          <OperationForm
            compact
            submitLabel="Send announcement"
            successLabel="Announcement saved."
            renderResult={(result: { sendAt: string | undefined }) =>
              result.sendAt
                ? `It goes out ${formatDateTime(result.sendAt)}.`
                : 'It was sent.'
            }
            refresh={[announcements.refetch]}
            recover={{
              key: draftKey(organizationId),
              fields: ['title', 'body'],
            }}
            before={({ values, update, pending }) => (
              <TemplatePicker
                organizationId={organizationId}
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
            fields={[
              {
                name: 'place',
                label: 'Where',
                required: true,
                description:
                  places.data && !places.data.complete
                    ? 'Not every class is listed here. Open the class to announce to it.'
                    : 'The organization, a site, a program or a class.',
                renderControl: ({ id, value, onChange, disabled }) => (
                  <Combobox
                    id={id}
                    options={placeOptions}
                    value={formText(value)}
                    onValueChange={onChange}
                    placeholder="Search by name"
                    emptyMessage={
                      places.error
                        ? requestErrorMessage(
                            places.error,
                            'These could not be loaded. Try again.',
                          )
                        : places.data
                          ? 'Nothing matches.'
                          : 'Loading.'
                    }
                    disabled={disabled}
                    required
                  />
                ),
              },
              {
                name: 'audience',
                label: 'Who receives it',
                required: true,
                initialValue: 'everyone',
                renderControl: ({ id, onChange, disabled, values }) => {
                  const classOnly =
                    readPlace(values['place'])?.kind === 'class';
                  return (
                    <Select
                      id={id}
                      value={audienceOf(values)}
                      disabled={disabled || classOnly}
                      onChange={(event) => onChange(event.target.value)}
                    >
                      {audiences.map((item) => (
                        <option key={item} value={item}>
                          {audienceLabels[item]}
                        </option>
                      ))}
                    </Select>
                  );
                },
              },
              {
                name: 'title',
                label: 'Title',
                required: true,
                validate: (value) =>
                  formText(value).trim().length > 160
                    ? 'Use 160 characters or fewer.'
                    : undefined,
              },
              {
                name: 'body',
                label: 'Message',
                type: 'textarea',
                required: true,
                validate: (value) =>
                  formText(value).trim().length > 5000
                    ? 'Use 5,000 characters or fewer.'
                    : undefined,
              },
              {
                name: 'sendAt',
                label: 'Send at',
                type: 'datetime-local',
                description:
                  "Leave this empty to send it now. The time is in this device's time zone.",
                validate: sendAtError,
              },
            ]}
            after={({ values }) => (
              <ReachPreview
                organizationId={organizationId}
                placeValue={formText(values['place'])}
                audience={audienceOf(values)}
                later={Boolean(values['sendAt'])}
              />
            )}
            onSubmit={async (values) => {
              const place = readPlace(values['place']);
              if (!place) throw new Error('Choose where it goes.');
              const sendAt = values['sendAt']
                ? localDateTimeInstant(values['sendAt'])
                : undefined;
              const text = {
                title: formText(values['title']).trim(),
                body: formText(values['body']).trim(),
                ...(sendAt ? { sendAt } : {}),
                idempotencyKey: values.idempotencyKey,
              };
              if (place.kind === 'class')
                unwrap(
                  await client.POST('/api/v1/classes/{classId}/announcements', {
                    headers,
                    params: { path: { classId: place.id } },
                    body: text,
                  }),
                );
              else
                unwrap(
                  await client.POST(
                    '/api/v1/organizations/{organizationId}/announcements',
                    {
                      headers,
                      params: { path },
                      body: {
                        ...text,
                        place: { kind: place.kind, id: place.id },
                        audience: audienceOf(values),
                      },
                    },
                  ),
                );
              return { sendAt };
            }}
          />
        </DrawerAction>
      }
    >
      <MutationNotice
        error={withdrawal.error}
        refreshError={withdrawal.refreshError}
        accepted={withdrawal.accepted ? 'Announcement taken back.' : undefined}
      />
      <DirectoryTable
        label="Announcements"
        caption="Announcements of this organization and its classes"
        rows={announcements.data?.items ?? []}
        rowKey={(item) => item.announcementId}
        columns={[
          {
            id: 'title',
            title: 'Announcement',
            render: (item) => item.title,
          },
          { id: 'audience', title: 'For', render: sentToText },
          {
            id: 'status',
            title: 'Status',
            render: (item) => {
              const status = announcementStatus(item);
              return (
                <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
              );
            },
          },
          {
            id: 'sent',
            title: 'Sent',
            render: (item) =>
              formatDateTime(item.publishedAt, { empty: 'Not sent' }),
          },
          { id: 'author', title: 'From', render: (item) => item.authorName },
          {
            id: 'actions',
            title: 'Actions',
            render: (item) => (
              <div className="action-row">
                {item.publishedAt ? (
                  <DrawerAction
                    label="Delivery"
                    title={item.title}
                    description={`${sentToText(item)}. Sent ${formatDateTime(item.publishedAt)}.`}
                  >
                    <AnnouncementReport announcementId={item.announcementId} />
                  </DrawerAction>
                ) : null}
                {item.withdrawnAt ? null : (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={withdrawal.pending}
                    onClick={() => void withdraw(item)}
                  >
                    {item.publishedAt ? 'Withdraw' : 'Cancel sending'}
                  </Button>
                )}
              </div>
            ),
          },
        ]}
        state={queryView(announcements, 'Loading announcements.')}
        onRetry={() => void announcements.refetch()}
        empty={<EmptyState title="No announcements yet" kind="records" />}
        pagination={
          <Pages
            first={Boolean(cursor)}
            next={announcements.data?.nextCursor ?? undefined}
            onChange={setCursor}
          />
        }
      />
    </Panel>
  );
}

/** How many people would be told now, before anything is sent. */
function ReachPreview({
  organizationId,
  placeValue,
  audience,
  later,
}: {
  organizationId: string;
  placeValue: string;
  audience: Audience;
  later: boolean;
}) {
  const { client, scopeKey } = useScopedSdk();
  const place = readPlace(placeValue);
  const reach = useSdkQuery(
    `${scopeKey}:announcement-reach:${organizationId}:${placeValue}:${audience}`,
    async (signal) =>
      place
        ? unwrap(
            await client.GET(
              '/api/v1/organizations/{organizationId}/announcement-reach',
              {
                headers: { 'x-becomuna-organization': organizationId },
                signal,
                params: {
                  path: { organizationId },
                  query: { placeKind: place.kind, placeId: place.id, audience },
                },
              },
            ),
          )
        : null,
  );
  if (!place) return null;
  if (reach.error)
    return (
      <Notice tone="attention">
        {requestErrorMessage(
          reach.error,
          'The number of people could not be checked.',
        )}
      </Notice>
    );
  if (!reach.data) return <Notice tone="info">Counting people.</Notice>;
  const parts = reachParts(reach.data);
  if (!parts)
    return (
      <Notice tone="attention">
        {later
          ? 'Nobody would receive this today. People who join before it goes out are told.'
          : 'Nobody would receive this now.'}
      </Notice>
    );
  return (
    <Notice tone="info">
      {later
        ? `Today this would reach ${parts}. Who receives it is decided when it goes out.`
        : `This reaches ${parts}.`}
    </Notice>
  );
}
