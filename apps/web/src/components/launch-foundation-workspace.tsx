import { Button, Notice, Panel, QueryState, Stack } from '@becomuna/brentwood';
import { useState } from 'react';
import type { paths } from '@becomuna/sdk';
import { unwrap } from '../lib/api.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkQuery } from '../lib/query.js';
import { OperationForm, formText } from './operation-form.js';
import { LaunchBriefEditor } from './launch-brief-editor.js';

const launch =
  '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}' as const;
const workspacePath = `${launch}/workspace` as const;
export type LaunchTarget =
  paths[typeof workspacePath]['get']['parameters']['path'];
export type LaunchStreamKey =
  paths[`${typeof launch}/workstreams/{workstream}`]['get']['parameters']['path']['workstream'];

const labels: Record<LaunchStreamKey, string> = {
  website_brand: 'Website & Brand',
  programs_curriculum: 'Programs & Curriculum',
  faculty_staffing: 'Faculty & Staffing',
  outreach_recruitment: 'Outreach & Recruitment',
  enrollment_registration: 'Enrollment & Registration',
  operational_readiness: 'Operational Readiness',
  opening_readiness_review: 'Opening Readiness Review',
  site_operations_transition: 'Transition to Site Operations',
};

export function LaunchFoundationWorkspace({
  target,
}: {
  target: LaunchTarget;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': target.organizationId };
  const key = JSON.stringify([scopeKey, 'launch-foundation', target]);
  const [selected, setSelected] = useState<LaunchStreamKey>('website_brand');
  const workspace = useSdkQuery(key, async (signal) =>
    unwrap(
      await client.GET(workspacePath, {
        headers,
        signal,
        params: { path: target },
      }),
    ),
  );
  const current = workspace.data;
  return (
    <Panel title="Launch Studio">
      <QueryState
        loading={workspace.loading ? 'Loading the workspace.' : undefined}
        error={
          workspace.error instanceof Error ? workspace.error.message : undefined
        }
        onRetry={() => void workspace.refetch()}
      >
        {current && !current.opened ? (
          <OperationForm
            fields={[]}
            submitLabel="Open Launch Studio"
            onSubmit={async () =>
              unwrap(
                await client.POST(workspacePath, {
                  headers,
                  params: { path: target },
                }),
              )
            }
            refresh={[workspace.refetch]}
          />
        ) : null}
        {current?.opened ? (
          <Stack>
            <Notice tone="info">
              Work on these private briefs in any order. Approving a brief does
              not publish a website, enroll a learner or authorize opening.
            </Notice>
            <Panel title="Workstreams">
              <ul className="workspace-list">
                {current.workstreams.map((stream) => (
                  <li key={stream.key}>
                    <Button
                      variant={selected === stream.key ? 'default' : 'outline'}
                      onClick={() => setSelected(stream.key)}
                      aria-pressed={selected === stream.key}
                    >
                      {labels[stream.key]}
                    </Button>
                    <span>{stream.state.replaceAll('_', ' ')}</span>
                    {stream.blocker ? <small>{stream.blocker}</small> : null}
                  </li>
                ))}
              </ul>
            </Panel>
            <Panel title="Readiness">
              <p>
                Private generation:{' '}
                {current.readiness.generate.ready ? 'Ready' : 'Not ready'}
              </p>
              <p>
                Published:{' '}
                {current.readiness.published.ready ? 'Ready' : 'Not ready'}
              </p>
              <p>
                Operation:{' '}
                {current.readiness.operate.ready ? 'Ready' : 'Not ready'}
              </p>
              <ul>
                {current.readiness.operate.blockers.map((blocker, index) => (
                  <li key={`${blocker}:${index}`}>
                    {blocker.replaceAll('_', ' ')}
                  </li>
                ))}
              </ul>
            </Panel>
            <LaunchBriefEditor
              key={`${key}:${selected}`}
              target={{ ...target, workstream: selected }}
              title={labels[selected]}
              refreshWorkspace={workspace.refetch}
            />
            <LaunchInputs key={key} target={target} selected={selected} />
          </Stack>
        ) : null}
      </QueryState>
    </Panel>
  );
}

function LaunchInputs({
  target,
  selected,
}: {
  target: LaunchTarget;
  selected: LaunchStreamKey;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': target.organizationId };
  const [cursor, setCursor] = useState<string>();
  const inputs = useSdkQuery(
    JSON.stringify([scopeKey, 'launch-inputs', target, cursor]),
    async (signal) =>
      unwrap(
        await client.GET(`${launch}/inputs`, {
          headers,
          signal,
          params: {
            path: target,
            query: { limit: 20, ...(cursor ? { cursor } : {}) },
          },
        }),
      ),
  );
  return (
    <Panel title="Private source material">
      <OperationForm
        draftKey={selected}
        fields={[
          { name: 'label', label: 'Source title', required: true },
          {
            name: 'content',
            label: 'Notes or source text',
            type: 'textarea',
            required: true,
          },
          {
            name: 'rights',
            label: 'Rights basis',
            type: 'select',
            required: true,
            options: [
              { value: 'owned', label: 'Owned' },
              { value: 'licensed', label: 'Licensed' },
              { value: 'permission', label: 'Permission' },
              { value: 'public_reference', label: 'Public reference' },
              { value: 'unknown', label: 'Unknown' },
            ],
            initialValue: 'unknown',
          },
        ]}
        submitLabel="Save source to selected workstream"
        onSubmit={async (values) =>
          unwrap(
            await client.POST(`${launch}/inputs`, {
              headers,
              params: { path: target },
              body: {
                kind: 'text',
                workstream: selected,
                label: formText(values['label']),
                content: formText(values['content']),
                rightsBasis: formText(values['rights']) as
                  | 'owned'
                  | 'licensed'
                  | 'permission'
                  | 'public_reference'
                  | 'unknown',
                idempotencyKey: values.idempotencyKey,
              },
            }),
          )
        }
        refresh={[inputs.refetch]}
        successLabel="Source saved."
      />
      <QueryState
        loading={inputs.loading ? 'Loading saved sources.' : undefined}
        error={inputs.error instanceof Error ? inputs.error.message : undefined}
        onRetry={() => void inputs.refetch()}
      >
        <ul className="workspace-list">
          {inputs.data?.items.map((input) => (
            <li key={input.id}>
              <strong>
                {input.redactedAt ? 'Redacted source' : input.label}
              </strong>
              <small>
                {input.workstream
                  ? labels[input.workstream as LaunchStreamKey]
                  : 'Launch-wide'}{' '}
                · {input.kind}
              </small>
              {input.content && !input.redactedAt ? (
                <p>{input.content}</p>
              ) : null}
            </li>
          ))}
        </ul>
        <div className="action-row">
          <Button
            variant="outline"
            disabled={!cursor || inputs.loading}
            onClick={() => setCursor(undefined)}
          >
            First page
          </Button>
          <Button
            variant="outline"
            disabled={!inputs.data?.nextCursor || inputs.loading}
            onClick={() => setCursor(inputs.data?.nextCursor || undefined)}
          >
            Next page
          </Button>
        </div>
      </QueryState>
    </Panel>
  );
}
