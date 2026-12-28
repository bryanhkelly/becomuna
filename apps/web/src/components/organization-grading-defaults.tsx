import { Notice, Panel } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import { gradingSettingsFields, gradingSettingsFrom } from '../lib/grading.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { formText, OperationForm } from './operation-form.js';

const path = '/api/v1/organizations/{organizationId}/gradebook-defaults';

/** Grading settings that new class policies in the organization start from. */
export function OrganizationGradingDefaults({
  organizationId,
}: {
  organizationId: string;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const defaults = useSdkQuery(
    `${scopeKey}:gradebook-defaults:${organizationId}`,
    async (signal) =>
      unwrap(
        await client.GET(path, {
          headers,
          signal,
          params: { path: { organizationId } },
        }),
      ),
  );
  const data = defaults.data;
  if (defaults.error instanceof Error)
    return <Notice tone="danger">{defaults.error.message}</Notice>;
  if (!data) return <p>Loading grading defaults.</p>;
  return (
    <Panel
      title="Grading defaults"
      description="How missing, ungraded and undated work counts in classes set up from now on. Classes already set up keep their rules."
    >
      <OperationForm
        fields={[
          ...gradingSettingsFields(data.settings),
          {
            name: 'locked',
            label: 'Every class must use these rules',
            type: 'checkbox',
            initialValue: data.locked,
          },
        ]}
        submitLabel="Save grading defaults"
        successLabel="Grading defaults saved."
        renderResult={() => null}
        refresh={[defaults.refetch]}
        onSubmit={async (values) =>
          unwrap(
            await client.POST(path, {
              headers,
              params: { path: { organizationId } },
              body: {
                settings: gradingSettingsFrom(values),
                locked: values['locked'] === true,
                expectedRevision: data.revision,
                idempotencyKey: formText(values['idempotencyKey']),
              },
            }),
          )
        }
      />
    </Panel>
  );
}
