import { Notice, Panel } from '@becomuna/brentwood';
import { unwrap } from '../lib/api.js';
import {
  gradingSettingsFields,
  gradingSettingsFrom,
  gradingSettingsText,
} from '../lib/grading.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { gradeCategoryFields } from './grade-category-fields.js';
import { formText, OperationForm } from './operation-form.js';

const path = '/api/v1/organizations/{organizationId}/gradebook-defaults';
const programPath =
  '/api/v1/organizations/{organizationId}/programs/{programId}/gradebook-defaults';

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
      description="How grades add up, and how missing, ungraded and undated work counts, in classes set up from now on. A program may have its own rules unless you require these. Classes already set up keep their rules."
    >
      <OperationForm
        fields={[
          ...gradingSettingsFields(data.settings),
          ...gradeCategoryFields(data.settings),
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

/** One program's own rules, for classes set up from now on. */
export function ProgramGradingDefaults({
  organizationId,
  programId,
}: {
  organizationId: string;
  programId: string;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': organizationId };
  const params = { path: { organizationId, programId } };
  const defaults = useSdkQuery(
    `${scopeKey}:program-gradebook-defaults:${organizationId}:${programId}`,
    async (signal) =>
      unwrap(await client.GET(programPath, { headers, signal, params })),
  );
  const data = defaults.data;
  if (defaults.error instanceof Error)
    return <Notice tone="danger">{defaults.error.message}</Notice>;
  if (!data) return <p>Loading grading rules.</p>;
  if (data.organizationLocked)
    return (
      <Notice tone="info">
        Your organization sets how grades add up, and how missing and ungraded
        work counts, in every class: {gradingSettingsText(data.settings)}
      </Notice>
    );
  return (
    <Panel
      title="Grading rules"
      description="How grades add up, and how missing, ungraded and undated work counts, in this program's classes set up from now on. Classes already set up keep their rules."
    >
      <OperationForm
        fields={[
          {
            name: 'rules',
            label: 'Rules for this program',
            type: 'select',
            required: true,
            options: [
              { value: 'organization', label: 'Same as the organization' },
              { value: 'program', label: 'Use the choices below' },
            ],
            initialValue: data.source,
            description:
              'The remaining choices only count with "Use the choices below".',
          },
          ...gradingSettingsFields(data.settings),
          ...gradeCategoryFields(data.settings),
          {
            name: 'locked',
            label: 'Every class in this program must use these rules',
            type: 'checkbox',
            initialValue: data.source === 'program' && data.locked,
          },
        ]}
        submitLabel="Save grading rules"
        successLabel="Grading rules saved."
        renderResult={() => null}
        refresh={[defaults.refetch]}
        onSubmit={async (values) =>
          unwrap(
            await client.POST(programPath, {
              headers,
              params,
              body: {
                ...(values['rules'] === 'program'
                  ? { settings: gradingSettingsFrom(values) }
                  : {}),
                locked:
                  values['rules'] === 'program' && values['locked'] === true,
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
