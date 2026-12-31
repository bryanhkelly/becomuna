import { Button, Notice, Panel, QueryState, Stack } from '@becomuna/brentwood';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { paths } from '@becomuna/sdk';
import { unwrap } from '../lib/api.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkQuery } from '../lib/query.js';
import { OperationForm } from './operation-form.js';
import { LaunchInputs } from './launch-inputs.js';
import { LaunchBriefEditor } from './launch-brief-editor.js';

const launch =
  '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}' as const;
const workspacePath = `${launch}/workspace` as const;
export type LaunchTarget =
  paths[typeof workspacePath]['get']['parameters']['path'];
export type LaunchStreamKey =
  paths[`${typeof launch}/workstreams/{workstream}`]['get']['parameters']['path']['workstream'];

const labels: Record<LaunchStreamKey, string> = {
  site_identity: 'Your Site',
  delivery: 'Delivery',
  network_affiliation: 'Network',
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
  studioHref,
}: {
  target: LaunchTarget;
  /** The guided studio, where each section is a conversation. */
  studioHref?: string;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': target.organizationId };
  const key = JSON.stringify([scopeKey, 'launch-foundation', target]);
  const [search] = useSearchParams();
  const requested = search.get('section');
  const [selected, setSelected] = useState<LaunchStreamKey>(
    requested && Object.hasOwn(labels, requested)
      ? (requested as LaunchStreamKey)
      : 'website_brand',
  );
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
  // A finished launch is read-only: the server refuses changes to it.
  const editable =
    current?.launchState === 'draft' || current?.launchState === 'in_progress';
  return (
    <Panel title="Launch Studio">
      <QueryState
        loading={workspace.loading ? 'Loading the workspace.' : undefined}
        error={
          workspace.error instanceof Error ? workspace.error.message : undefined
        }
        onRetry={() => void workspace.refetch()}
      >
        {current && !current.opened && !editable ? (
          <p>Nothing was answered in Launch Studio for this launch.</p>
        ) : null}
        {current && !current.opened && editable ? (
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
            {editable ? (
              <Notice tone="info">
                Work on these private briefs in any order. Approving a brief
                does not publish a website, enroll a learner or authorize
                opening.
                {studioHref ? (
                  <>
                    {' '}
                    <Link to={studioHref}>
                      Continue in the guided Launch Studio
                    </Link>
                  </>
                ) : null}
              </Notice>
            ) : null}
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
            {selected === 'website_brand' && editable ? (
              <Notice tone="info">
                <Link
                  to={`/organizations/${target.organizationId}/operations/${target.operationId}/sites/${target.siteId}/website?launchId=${target.launchId}`}
                >
                  Open Website &amp; Brand production
                </Link>{' '}
                to compile a public draft from this brief on the server using
                the installed registry design pack.
              </Notice>
            ) : null}
            <LaunchBriefEditor
              key={`${key}:${selected}`}
              target={{ ...target, workstream: selected }}
              title={labels[selected]}
              editable={editable}
              refreshWorkspace={workspace.refetch}
            />
            <LaunchInputs
              key={key}
              target={target}
              selected={selected}
              editable={editable}
              labels={labels}
            />
          </Stack>
        ) : null}
      </QueryState>
    </Panel>
  );
}
