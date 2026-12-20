import { Notice, Panel, RecordFacts } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import {
  recruitmentListNameError,
  type RecruitmentList,
} from '../lib/recruitment.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formText, OperationForm } from './operation-form.js';

/** Group consented prospects into named recruitment lists for campaigns. */
export function RecruitmentLists({
  organizationId,
  lists,
  onListCreated,
  prospects,
}: {
  organizationId: string;
  lists: readonly RecruitmentList[];
  onListCreated: (list: RecruitmentList) => void;
  prospects: readonly { value: string; label: string }[];
}) {
  const { client } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  return (
    <Panel
      title="Recruitment lists"
      description="Named groups of prospects. Adding a prospect sends nothing; campaigns decide what is sent and when."
    >
      <OperationForm
        compact
        fields={[
          {
            name: 'name',
            label: 'List name',
            required: true,
            validate: (value) => recruitmentListNameError(formText(value)),
          },
        ]}
        submitLabel="Create list"
        successLabel="Recruitment list created."
        onSubmit={async (values) =>
          unwrap(
            await client.POST(
              '/api/v1/organizations/{organizationId}/recruitment-lists',
              {
                headers,
                params: { path: { organizationId } },
                body: {
                  id: values.idempotencyKey,
                  name: formText(values['name']).trim(),
                },
              },
            ),
          )
        }
        onSuccess={(list) => onListCreated(list)}
      />
      {lists.length === 0 ? (
        <Notice tone="info">
          Lists you create here can receive prospects straight away. Existing
          lists are not listed yet.
        </Notice>
      ) : (
        <RecordFacts
          items={lists.map((list) => ({ label: 'List', value: list.name }))}
        />
      )}
      {lists.length > 0 && prospects.length > 0 ? (
        <OperationForm
          compact
          fields={[
            {
              name: 'listId',
              label: 'List',
              type: 'select',
              required: true,
              options: lists.map((list) => ({
                value: list.listId,
                label: list.name,
              })),
            },
            {
              name: 'prospectId',
              label: 'Prospect',
              type: 'select',
              required: true,
              options: prospects,
            },
          ]}
          submitLabel="Add to list"
          successLabel="Prospect added to the list."
          onSubmit={async (values) =>
            unwrap(
              await client.POST(
                '/api/v1/organizations/{organizationId}/recruitment-lists/{listId}/members',
                {
                  headers,
                  params: {
                    path: {
                      organizationId,
                      listId: formText(values['listId']),
                    },
                  },
                  body: {
                    id: values.idempotencyKey,
                    prospectId: formText(values['prospectId']),
                  },
                },
              ),
            )
          }
        />
      ) : null}
    </Panel>
  );
}
