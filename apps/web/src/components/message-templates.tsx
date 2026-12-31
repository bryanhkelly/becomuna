import {
  Button,
  DirectoryTable,
  EmptyState,
  Panel,
  StatusBadge,
} from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import {
  useMessageTemplates,
  type MessageTemplate,
} from '../lib/message-templates.js';
import type { OperationField } from '../lib/operation-draft.js';
import { queryView } from '../lib/page-state.js';
import { useBrentwoodConfirmation } from '../lib/use-brentwood-confirmation.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { DrawerAction } from './drawer-action.js';
import { MutationNotice } from './mutation-notice.js';
import { formText, OperationForm } from './operation-form.js';

const atMost = (limit: number) => (value: unknown) =>
  formText(value).trim().length > limit
    ? `Use ${limit.toLocaleString()} characters or fewer.`
    : undefined;

function templateFields(template?: MessageTemplate): OperationField[] {
  return [
    {
      name: 'name',
      label: 'Template name',
      required: true,
      initialValue: template?.name ?? '',
      validate: atMost(80),
    },
    {
      name: 'title',
      label: 'Title or subject',
      required: true,
      initialValue: template?.title ?? '',
      validate: atMost(120),
    },
    {
      name: 'body',
      label: 'Message',
      type: 'textarea',
      required: true,
      initialValue: template?.body ?? '',
      validate: atMost(4000),
    },
  ];
}

const wordingOf = (values: Record<string, unknown>) => ({
  name: formText(values['name']).trim(),
  title: formText(values['title']).trim(),
  body: formText(values['body']).trim(),
});

/** Text people send often, kept once for the whole staff or for yourself. */
export function MessageTemplates({
  organizationId,
}: {
  organizationId: string;
}) {
  const { client, session } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const templates = useMessageTemplates(organizationId);
  const removal = useSdkMutation<unknown>();
  const confirmation = useBrentwoodConfirmation();
  const canShare = !session?.workspace.siteScoped;

  return (
    <Panel
      title="Message templates"
      description="Text you send often. Choose one when you write an announcement or a message."
      actions={
        <DrawerAction
          label="New template"
          title="New message template"
          description="It is only text. You still choose who each message goes to."
        >
          <OperationForm
            compact
            submitLabel="Save template"
            successLabel="Template saved."
            renderResult={() => null}
            refresh={[templates.refetch]}
            fields={[
              ...templateFields(),
              ...(canShare
                ? [
                    {
                      name: 'shared',
                      label: 'Share with all staff',
                      type: 'checkbox' as const,
                      initialValue: true,
                    },
                  ]
                : []),
            ]}
            onSubmit={async (values) =>
              unwrap(
                await client.POST(
                  '/api/v1/organizations/{organizationId}/message-templates',
                  {
                    headers,
                    params: { path: { organizationId } },
                    body: {
                      ...wordingOf(values),
                      shared: canShare && values['shared'] === true,
                      idempotencyKey: values.idempotencyKey,
                    },
                  },
                ),
              )
            }
          />
        </DrawerAction>
      }
    >
      <MutationNotice
        error={removal.error}
        refreshError={removal.refreshError}
        accepted={removal.accepted ? 'Template removed.' : undefined}
      />
      <DirectoryTable
        label="Message templates"
        caption="Shared templates and your own"
        rows={templates.data ?? []}
        rowKey={(item) => item.templateId}
        columns={[
          { id: 'name', title: 'Template', render: (item) => item.name },
          { id: 'title', title: 'Title', render: (item) => item.title },
          {
            id: 'shared',
            title: 'Who can use it',
            render: (item) => (
              <StatusBadge>
                {item.shared ? 'All staff' : 'Only you'}
              </StatusBadge>
            ),
          },
          {
            id: 'updated',
            title: 'Changed',
            render: (item) => formatDateTime(item.updatedAt),
          },
          {
            id: 'actions',
            title: 'Actions',
            render: (item) =>
              item.canChange ? (
                <div className="action-row">
                  <DrawerAction
                    label="Edit"
                    title={`Edit ${item.name}`}
                    description="Messages already sent stay as they are."
                  >
                    <OperationForm
                      compact
                      draftKey={`${item.templateId}:${item.updatedAt}`}
                      submitLabel="Save changes"
                      successLabel="Template saved."
                      renderResult={() => null}
                      refresh={[templates.refetch]}
                      fields={templateFields(item)}
                      onSubmit={async (values) =>
                        unwrap(
                          await client.PUT(
                            '/api/v1/organizations/{organizationId}/message-templates/{templateId}',
                            {
                              headers,
                              params: {
                                path: {
                                  organizationId,
                                  templateId: item.templateId,
                                },
                              },
                              body: {
                                ...wordingOf(values),
                                shared: item.shared,
                              },
                            },
                          ),
                        )
                      }
                    />
                  </DrawerAction>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={removal.pending}
                    onClick={() => {
                      void (async () => {
                        if (
                          await confirmation.ask(
                            item.shared
                              ? `Remove "${item.name}" for all staff?`
                              : `Remove "${item.name}"?`,
                          )
                        )
                          await removal.execute(
                            async () =>
                              unwrap(
                                await client.POST(
                                  '/api/v1/organizations/{organizationId}/message-templates/{templateId}/remove',
                                  {
                                    headers,
                                    params: {
                                      path: {
                                        organizationId,
                                        templateId: item.templateId,
                                      },
                                    },
                                  },
                                ),
                              ),
                            {
                              intent: `remove-template:${item.templateId}`,
                              refresh: [templates.refetch],
                            },
                          );
                      })();
                    }}
                  >
                    Remove
                  </Button>
                </div>
              ) : null,
          },
        ]}
        state={queryView(templates, 'Loading templates.')}
        onRetry={() => void templates.refetch()}
        empty={<EmptyState title="No templates yet" kind="records" />}
      />
    </Panel>
  );
}
