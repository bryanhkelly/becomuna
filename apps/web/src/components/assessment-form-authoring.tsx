import {
  Button,
  MultiSelect,
  Notice,
  Panel,
  RecordFacts,
  Stack,
  StatusBadge,
} from '@becomuna/brentwood';
import { OperationForm, formText } from './operation-form.js';
import { MutationNotice } from './mutation-notice.js';
import { recordField } from './record-selectors.js';
import { unwrap } from '../lib/api.js';
import {
  publishedItemVersions,
  type AssessmentLifecycle,
} from '../lib/assessment-authoring.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';
import { useRecordChoices } from '../lib/record-choice-queries.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

type Update = (
  next: (current: AssessmentLifecycle) => AssessmentLifecycle,
) => void;

/** Compose published item versions into an assessment and publish it. */
export function AssessmentFormAuthoring({
  organizationId,
  lifecycle,
  update,
}: {
  organizationId: string;
  lifecycle: AssessmentLifecycle;
  update: Update;
}) {
  const { client, headers } = useScopedSdk();
  const publishing = useSdkMutation<{ versionId: string }>();
  const published = publishedItemVersions(lifecycle.items);
  const form = lifecycle.form;
  const authored = published.map((item, index) => ({
    value: item.versionId,
    label: `Item ${index + 1}: ${item.title} (${item.maxPoints} points)`,
  }));
  // Items published on an earlier visit, or by someone else in the organization.
  const earlier = useRecordChoices(organizationId, 'item_version', !form);
  const options = [
    ...authored,
    ...(earlier.data?.items ?? [])
      .filter((item) => !authored.some(({ value }) => value === item.id))
      .map((item) => ({
        value: item.id,
        label: item.label,
        description: item.detail ?? '',
      })),
  ];

  async function publish() {
    if (!form) return;
    await publishing.execute(
      async () =>
        unwrap(
          await client.POST('/api/v1/assessment-versions/{versionId}/publish', {
            headers,
            params: { path: { versionId: form.versionId } },
          }),
        ),
      {
        onAccepted: () =>
          update((state) =>
            state.form
              ? { ...state, form: { ...state.form, state: 'published' } }
              : state,
          ),
      },
    );
  }

  return (
    <Panel
      title="Assessment form"
      description="Compose published item versions, in order, into an assessment version. Items must belong to a bank owned by the same organization."
    >
      {form ? (
        <Stack>
          <RecordFacts
            columns={2}
            items={[
              { id: 'title', label: 'Assessment', value: form.title },
              {
                id: 'state',
                label: 'Lifecycle',
                value: (
                  <StatusBadge
                    tone={form.state === 'published' ? 'success' : 'neutral'}
                  >
                    {form.state === 'published' ? 'Published' : 'Draft'}
                  </StatusBadge>
                ),
              },
            ]}
          />
          {form.state === 'draft' ? (
            <>
              <Notice tone="attention">
                Publishing makes this assessment version immutable. It does not
                open an administration, grant learner access or record a grade.
              </Notice>
              <MutationNotice
                error={publishing.error}
                refreshError={publishing.refreshError}
              />
              <div>
                <Button
                  onClick={() => void publish()}
                  loading={publishing.pending}
                  disabled={publishing.pending}
                >
                  Publish assessment form
                </Button>
              </div>
            </>
          ) : null}
        </Stack>
      ) : (
        <OperationForm
          draftKey={`assessment-form:${organizationId}`}
          submitLabel="Author assessment form"
          successLabel="Assessment form authored as a draft."
          fields={[
            recordField(
              {
                name: 'ownerId',
                label: 'Owning organization',
                required: true,
                initialValue: organizationId,
                description: 'The organization that owns the item bank.',
              },
              organizationId,
              'organization',
            ),
            { name: 'title', label: 'Assessment title', required: true },
            {
              name: 'itemVersionIds',
              label: 'Published items',
              initialValue: '',
              renderControl: ({ id, value, onChange, disabled }) => (
                <MultiSelect
                  id={id}
                  options={options}
                  value={Array.isArray(value) ? (value as string[]) : []}
                  onValueChange={onChange}
                  emptyMessage={
                    earlier.error
                      ? 'Earlier items could not be loaded.'
                      : 'Publish an item version first.'
                  }
                  disabled={disabled}
                />
              ),
            },
          ]}
          onSubmit={async (values) => {
            const selected = Array.isArray(values['itemVersionIds'])
              ? (values['itemVersionIds'] as string[])
              : [];
            const itemVersionIds = [...new Set(selected)];
            if (!itemVersionIds.length)
              throw new Error('Choose at least one published item.');
            const title = formText(values['title']).trim();
            const receipt = unwrap(
              await client.POST('/api/v1/assessments', {
                headers,
                body: {
                  ownerId: formText(values['ownerId']),
                  title,
                  // The gradebook names adopted results after this title.
                  configuration: { title, delivery: 'fixed' },
                  itemVersionIds,
                  idempotencyKey: values.idempotencyKey,
                },
              }),
            );
            return { ...receipt, title };
          }}
          onSuccess={(receipt) =>
            update((state) => ({
              ...state,
              form: {
                assessmentId: receipt.assessmentId,
                versionId: receipt.versionId,
                title: receipt.title,
                state: 'draft',
              },
            }))
          }
        />
      )}
    </Panel>
  );
}
