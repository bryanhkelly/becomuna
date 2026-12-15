import { Button, Notice, Panel, QueryState, Stack } from '@becomuna/brentwood';
import { useState } from 'react';
import type { paths } from '@becomuna/sdk';
import { unwrap } from '../lib/api.js';
import { useSdkQuery } from '../lib/query.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { OperationForm, formText } from './operation-form.js';
import { LaunchEvidence } from './launch-evidence.js';

const streamPath =
  '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/workstreams/{workstream}' as const;
type Target = paths[typeof streamPath]['get']['parameters']['path'];
type Detail =
  paths[typeof streamPath]['get']['responses'][200]['content']['application/json'];
type Definition = Detail['definitions'][number];
type Refresh = (() => Promise<void>)[];

function display(value: unknown): string {
  if (Array.isArray(value)) return value.map(String).join(', ');
  if (typeof value === 'string' || typeof value === 'number')
    return String(value);
  return 'Not established';
}

export function LaunchDecisionReview({
  target,
  path,
  revision,
  refresh,
}: {
  target: Target;
  path: string;
  revision: number;
  refresh: Refresh;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': target.organizationId };
  const [cursor, setCursor] = useState<string>();
  const decisions = useSdkQuery(
    JSON.stringify([scopeKey, 'launch-decisions', target, revision, cursor]),
    async (signal) =>
      unwrap(
        await client.GET(`${streamPath}/decisions`, {
          headers,
          signal,
          params: {
            path: target,
            query: { limit: 50, ...(cursor ? { cursor } : {}) },
          },
        }),
      ),
  );
  const decision = decisions.data?.items.find(
    (item) => item.path === path && item.state === 'approved',
  );
  return (
    <QueryState
      loading={decisions.loading ? 'Loading decisions.' : undefined}
      error={
        decisions.error instanceof Error ? decisions.error.message : undefined
      }
      onRetry={() => void decisions.refetch()}
    >
      <Notice tone="info">
        This choice is protected. Reconsidering it reopens only this decision;
        it does not publish or approve any other work.
      </Notice>
      {decision ? (
        <OperationForm
          draftKey={decision.id}
          fields={[
            {
              name: 'reason',
              label: 'Reason for reconsideration',
              required: true,
              type: 'textarea',
            },
          ]}
          submitLabel="Reconsider decision"
          successLabel="Decision reconsidered."
          onSubmit={async (values) =>
            unwrap(
              await client.POST(
                `${streamPath}/decisions/{decisionId}/reconsideration`,
                {
                  headers,
                  params: { path: { ...target, decisionId: decision.id } },
                  body: {
                    expectedRevision: revision,
                    reason: formText(values['reason']),
                  },
                },
              ),
            )
          }
          refresh={refresh}
        />
      ) : decisions.data ? (
        <Stack>
          <p>No matching active decision on this page.</p>
          <Button
            variant="outline"
            disabled={!cursor || decisions.loading}
            onClick={() => setCursor(undefined)}
          >
            First page
          </Button>
          <Button
            variant="outline"
            disabled={!decisions.data.nextCursor || decisions.loading}
            onClick={() => setCursor(decisions.data?.nextCursor || undefined)}
          >
            Next page
          </Button>
        </Stack>
      ) : null}
    </QueryState>
  );
}

export function LaunchProposalReview({
  target,
  revision,
  briefRevision,
  definitions,
  decidedPaths,
  refresh,
}: {
  target: Target;
  revision: number;
  briefRevision: number;
  definitions: Definition[];
  decidedPaths: string[];
  refresh: Refresh;
}) {
  const { client, scopeKey } = useScopedSdk();
  const headers = { 'x-becomuna-organization': target.organizationId };
  const [cursor, setCursor] = useState<string>();
  const proposals = useSdkQuery(
    JSON.stringify([scopeKey, 'launch-proposals', target, revision, cursor]),
    async (signal) =>
      unwrap(
        await client.GET(`${streamPath}/proposals`, {
          headers,
          signal,
          params: {
            path: target,
            query: { limit: 20, ...(cursor ? { cursor } : {}) },
          },
        }),
      ),
  );
  const label = (path: string) =>
    definitions.find((definition) => definition.path === path)?.label ?? path;
  return (
    <Panel title="Proposed changes">
      <QueryState
        loading={proposals.loading ? 'Loading proposals.' : undefined}
        error={
          proposals.error instanceof Error ? proposals.error.message : undefined
        }
        onRetry={() => void proposals.refetch()}
      >
        {proposals.data?.items.length === 0 ? (
          <p>No proposals on this page.</p>
        ) : null}
        {proposals.data?.items.map((proposal) => {
          const stale = proposal.baseBriefRevision !== briefRevision;
          const protectedPaths = [
            ...Object.keys(proposal.changes.set),
            ...proposal.changes.clear,
          ].filter((path) => decidedPaths.includes(path));
          const canApply = !stale && protectedPaths.length === 0;
          return (
            <Panel
              key={proposal.id}
              title={
                proposal.origin === 'assistant'
                  ? 'Assistant proposal'
                  : 'Manual proposal'
              }
            >
              <Stack>
                <p>
                  {proposal.state} · Based on brief {proposal.baseBriefRevision}
                </p>
                {proposal.generator ? (
                  <p>
                    Generated by {proposal.generator.provider} /{' '}
                    {proposal.generator.model}
                  </p>
                ) : null}
                <ul>
                  {Object.entries(proposal.changes.set).map(([path, field]) => (
                    <li key={path}>
                      <strong>{label(path)}: </strong>
                      {field.state === 'known'
                        ? display(field.value)
                        : field.state}
                      {field.basis ? (
                        <small> ({field.basis.replaceAll('_', ' ')})</small>
                      ) : null}
                      {field.note ? <p>{field.note}</p> : null}
                      <LaunchEvidence
                        target={target}
                        anchors={field.evidence}
                      />
                      {field.state === 'conflicted' ? (
                        <ul>
                          {field.alternatives?.map((alternative, index) => (
                            <li key={index}>
                              {display(alternative.value)}
                              <LaunchEvidence
                                target={target}
                                anchors={alternative.evidence}
                              />
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </li>
                  ))}
                  {proposal.changes.clear.map((path) => (
                    <li key={path}>Clear {label(path)}</li>
                  ))}
                </ul>
                {proposal.findings.map((finding, index) => (
                  <div key={index}>
                    <p>
                      <strong>{finding.kind.replaceAll('_', ' ')}: </strong>
                      {finding.path ? `${label(finding.path)} — ` : ''}
                      {finding.message}
                    </p>
                    <LaunchEvidence
                      target={target}
                      anchors={finding.evidence}
                    />
                  </div>
                ))}
                {proposal.state === 'submitted' ? (
                  <>
                    {stale ? (
                      <Notice tone="attention">
                        This proposal uses an earlier brief. Reject it and
                        request a new proposal.
                      </Notice>
                    ) : null}
                    {protectedPaths.length ? (
                      <Notice tone="attention">
                        Protected choices:{' '}
                        {protectedPaths.map(label).join(', ')}.
                      </Notice>
                    ) : null}
                    {canApply ? (
                      <OperationForm
                        draftKey={`apply:${proposal.id}`}
                        fields={[]}
                        submitLabel="Apply proposed changes"
                        successLabel="Proposal applied to private brief."
                        onSubmit={async () =>
                          unwrap(
                            await client.POST(
                              `${streamPath}/proposals/{proposalId}/decision`,
                              {
                                headers,
                                params: {
                                  path: { ...target, proposalId: proposal.id },
                                },
                                body: {
                                  decision: 'applied',
                                  expectedRevision: revision,
                                },
                              },
                            ),
                          )
                        }
                        refresh={[proposals.refetch, ...refresh]}
                      />
                    ) : null}
                    <OperationForm
                      draftKey={`reject:${proposal.id}`}
                      fields={[
                        {
                          name: 'note',
                          label: 'Reason for rejection',
                          type: 'textarea',
                        },
                      ]}
                      submitLabel="Reject proposal"
                      successLabel="Proposal rejected."
                      onSubmit={async (values) => {
                        const note = formText(values['note']).trim();
                        return unwrap(
                          await client.POST(
                            `${streamPath}/proposals/{proposalId}/decision`,
                            {
                              headers,
                              params: {
                                path: { ...target, proposalId: proposal.id },
                              },
                              body: {
                                decision: 'rejected',
                                expectedRevision: revision,
                                ...(note ? { note } : {}),
                              },
                            },
                          ),
                        );
                      }}
                      refresh={[proposals.refetch, ...refresh]}
                    />
                  </>
                ) : null}
                {proposal.decisionNote ? <p>{proposal.decisionNote}</p> : null}
              </Stack>
            </Panel>
          );
        })}
        <div className="action-row">
          <Button
            variant="outline"
            disabled={!cursor || proposals.loading}
            onClick={() => setCursor(undefined)}
          >
            First page
          </Button>
          <Button
            variant="outline"
            disabled={!proposals.data?.nextCursor || proposals.loading}
            onClick={() => setCursor(proposals.data?.nextCursor || undefined)}
          >
            Next page
          </Button>
        </div>
      </QueryState>
    </Panel>
  );
}
