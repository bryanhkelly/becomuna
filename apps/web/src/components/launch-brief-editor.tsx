import { Button, Notice, Panel, QueryState, Stack } from '@becomuna/brentwood';
import { useState } from 'react';
import type { paths } from '@becomuna/sdk';
import { unwrap } from '../lib/api.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkQuery } from '../lib/query.js';
import {
  OperationForm,
  formText,
  type OperationField,
} from './operation-form.js';
import {
  LaunchDecisionReview,
  LaunchProposalReview,
} from './launch-workstream-review.js';
import { LaunchWorkstreamHistory } from './launch-workstream-history.js';

const streamPath =
  '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/workstreams/{workstream}' as const;
type Target = paths[typeof streamPath]['get']['parameters']['path'];
type Detail =
  paths[typeof streamPath]['get']['responses'][200]['content']['application/json'];
type Definition = Detail['definitions'][number];
type BriefField = Detail['fields'][string];

function displayValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(String).join('\n');
  return typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : '';
}

function manualValue(definition: Definition, value: unknown) {
  const text = formText(value);
  if (definition.type === 'text_list') {
    return text
      .split('\n')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  if (definition.type === 'count') return Number(text);
  return text.trim();
}

function control(
  definition: Definition,
  field: BriefField | undefined,
): OperationField {
  const type =
    definition.type === 'choice'
      ? 'select'
      : definition.type === 'text_list' || definition.type === 'long_text'
        ? 'textarea'
        : definition.type === 'count'
          ? 'number'
          : 'text';
  return {
    name: 'value',
    label: definition.label,
    required: true,
    type,
    initialValue: field?.state === 'known' ? displayValue(field.value) : '',
    ...(definition.type === 'choice'
      ? {
          options: definition.options.map((option) => ({
            label: option.replaceAll('_', ' '),
            value: option,
          })),
        }
      : {}),
    ...(definition.type === 'text_list'
      ? { description: 'Enter one item per line.' }
      : {}),
    ...(definition.type === 'date' ? { description: 'Use YYYY-MM-DD.' } : {}),
    ...(definition.type === 'color'
      ? { description: 'Use a lowercase hex color, such as #1a2b3c.' }
      : {}),
  };
}

export function LaunchBriefEditor({
  target,
  title,
  editable,
  refreshWorkspace,
}: {
  target: Target;
  title: string;
  /** False once the launch is finished: the answers are read-only. */
  editable: boolean;
  refreshWorkspace: () => Promise<void>;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': target.organizationId };
  const params = { path: target };
  const key = JSON.stringify([scopeKey, 'launch-brief', target]);
  const [selected, setSelected] = useState<string>();
  const detail = useSdkQuery(key, async (signal) =>
    unwrap(await client.GET(streamPath, { headers, params, signal })),
  );
  const data = detail.data;
  const definition = data?.definitions.find((item) => item.path === selected);
  const refresh = [detail.refetch, refreshWorkspace];
  return (
    <Panel title={title}>
      <QueryState
        loading={detail.loading ? 'Loading brief.' : undefined}
        error={detail.error instanceof Error ? detail.error.message : undefined}
        onRetry={() => void detail.refetch()}
      >
        {data ? (
          <Stack>
            <p>
              Brief revision {data.briefRevision} ·{' '}
              {data.state.replaceAll('_', ' ')}
            </p>
            {data.generation.ready ? (
              <Notice tone="success">
                Required choices are complete and decided.
              </Notice>
            ) : (
              <p>
                {data.generation.missing.length} required missing ·{' '}
                {data.generation.unresolved.length} unresolved ·{' '}
                {data.generation.undecided.length} awaiting decisions
              </p>
            )}
            <ul className="workspace-list">
              {data.definitions.map((item) => {
                const field = data.fields[item.path];
                const approved = data.decidedPaths.includes(item.path);
                return (
                  <li key={item.path}>
                    <strong>
                      {item.label}
                      {item.required ? ' (required)' : ''}
                    </strong>
                    <span>
                      {field?.state === 'known'
                        ? displayValue(field.value)
                        : field?.state === 'conflicted'
                          ? 'Conflicting information'
                          : 'Not established'}
                    </span>
                    {field?.state === 'conflicted' ? (
                      <ul>
                        {field.alternatives?.map((alternative, index) => (
                          <li key={index}>{displayValue(alternative.value)}</li>
                        ))}
                      </ul>
                    ) : null}
                    {field?.note ? <p>{field.note}</p> : null}
                    <small>
                      {approved
                        ? 'Approved decision'
                        : (field?.basis?.replaceAll('_', ' ') ??
                          'Not approved')}
                    </small>
                    {editable ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setSelected(item.path)}
                        aria-pressed={selected === item.path}
                      >
                        Review field
                      </Button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            {definition && editable ? (
              <Panel title={definition.label}>
                {data.decidedPaths.includes(definition.path) ? (
                  <LaunchDecisionReview
                    target={target}
                    path={definition.path}
                    revision={data.revision}
                    refresh={refresh}
                  />
                ) : (
                  <>
                    <OperationForm
                      draftKey={`${definition.path}:${data.revision}`}
                      fields={[
                        control(definition, data.fields[definition.path]),
                      ]}
                      submitLabel="Save confirmed value"
                      successLabel="Brief updated."
                      onSubmit={async (values) => {
                        const field: BriefField = {
                          state: 'known',
                          basis: 'user_confirmed',
                          value: manualValue(definition, values['value']),
                        };
                        return unwrap(
                          await client.POST(`${streamPath}/brief-revisions`, {
                            headers,
                            params,
                            body: {
                              expectedRevision: data.revision,
                              idempotencyKey: values.idempotencyKey,
                              changes: {
                                set: { [definition.path]: field },
                                clear: [],
                              },
                            },
                          }),
                        );
                      }}
                      refresh={refresh}
                    />
                    <OperationForm
                      draftKey={`unknown:${definition.path}:${data.revision}`}
                      fields={[
                        {
                          name: 'note',
                          label: 'What needs to be confirmed?',
                          type: 'textarea',
                          required: true,
                        },
                      ]}
                      submitLabel="Mark as unresolved"
                      successLabel="Question saved."
                      onSubmit={async (values) =>
                        unwrap(
                          await client.POST(`${streamPath}/brief-revisions`, {
                            headers,
                            params,
                            body: {
                              expectedRevision: data.revision,
                              idempotencyKey: values.idempotencyKey,
                              changes: {
                                set: {
                                  [definition.path]: {
                                    state: 'unknown',
                                    note: formText(values['note']),
                                  },
                                },
                                clear: [],
                              },
                            },
                          }),
                        )
                      }
                      refresh={refresh}
                    />
                    {data.fields[definition.path]?.state === 'known' &&
                    ['in_progress', 'blocked', 'ready_for_review'].includes(
                      data.state,
                    ) ? (
                      <OperationForm
                        draftKey={`approve:${definition.path}:${data.revision}`}
                        fields={[]}
                        submitLabel="Approve this choice"
                        onSubmit={async (values) =>
                          unwrap(
                            await client.POST(`${streamPath}/decisions`, {
                              headers,
                              params,
                              body: {
                                paths: [definition.path],
                                expectedRevision: data.revision,
                                idempotencyKey: values.idempotencyKey,
                              },
                            }),
                          )
                        }
                        refresh={refresh}
                      />
                    ) : null}
                  </>
                )}
              </Panel>
            ) : null}
            {editable ? (
              <LaunchProposalReview
                target={target}
                revision={data.revision}
                briefRevision={data.briefRevision}
                definitions={data.definitions}
                decidedPaths={data.decidedPaths}
                refresh={refresh}
              />
            ) : null}
            <LaunchWorkstreamHistory
              target={target}
              revision={data.revision}
              definitions={data.definitions}
            />
            {editable ? (
              <LaunchBriefTransition
                key={`transition:${data.revision}`}
                target={target}
                data={data}
                refresh={refresh}
              />
            ) : null}
          </Stack>
        ) : null}
      </QueryState>
    </Panel>
  );
}

function LaunchBriefTransition({
  target,
  data,
  refresh,
}: {
  target: Target;
  data: Detail;
  refresh: (() => Promise<void>)[];
}) {
  const { client } = useScopedSdk();
  const state =
    data.state === 'not_started' ||
    data.state === 'blocked' ||
    data.state === 'approved'
      ? 'in_progress'
      : data.state === 'in_progress'
        ? 'ready_for_review'
        : 'approved';
  const label =
    state === 'in_progress'
      ? 'Start or reopen brief'
      : state === 'ready_for_review'
        ? 'Submit for review'
        : 'Approve brief';
  return (
    <OperationForm
      fields={[]}
      submitLabel={label}
      onSubmit={async () =>
        unwrap(
          await client.POST(`${streamPath}/transitions`, {
            headers: { 'x-becomuna-organization': target.organizationId },
            params: { path: target },
            body: { state, expectedRevision: data.revision },
          }),
        )
      }
      refresh={refresh}
    />
  );
}
