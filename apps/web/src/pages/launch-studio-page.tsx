import {
  LaunchStudioPage as LaunchStudioView,
  type LaunchStudioFact,
  type LaunchStudioSection,
  type LaunchStudioTurn,
} from '@becomuna/brentwood';
import type { paths } from '@becomuna/sdk';
import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { requestErrorMessage } from '../lib/api-error.js';
import { unwrap } from '../lib/api.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
import { useSession } from '../lib/session.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';
import { useSdkMutation } from '../lib/use-sdk-mutation.js';

const launchPath =
  '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}' as const;
const streamPath = `${launchPath}/workstreams/{workstream}` as const;
const conversationPath = `${streamPath}/conversation` as const;

type Target = {
  organizationId: string;
  operationId: string;
  siteId: string;
  launchId: string;
};
type Conversation =
  paths[typeof conversationPath]['get']['responses'][200]['content']['application/json'];
type Definition = Conversation['workstream']['definitions'][number];

/** A brief value as the person reads it. */
function display(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.map(display).join(', ');
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return JSON.stringify(value) ?? '';
}

function facts(conversation: Conversation): LaunchStudioFact[] {
  const { fields, decidedPaths, definitions } = conversation.workstream;
  return definitions.map((definition: Definition) => {
    const field = fields[definition.path];
    const state: LaunchStudioFact['state'] = decidedPaths.includes(
      definition.path,
    )
      ? 'decided'
      : field?.state === 'known'
        ? 'confirmed'
        : field
          ? 'unknown'
          : 'missing';
    return {
      id: definition.path,
      label: definition.label,
      required: definition.required,
      state,
      value:
        field?.state === 'known'
          ? display(field.value)
          : field?.state === 'conflicted'
            ? (field.alternatives ?? [])
                .map((item) => display(item.value))
                .join(' or ')
            : null,
    };
  });
}

function turns(conversation: Conversation): LaunchStudioTurn[] {
  const labels = new Map(
    conversation.workstream.definitions.map((item) => [item.path, item.label]),
  );
  return conversation.turns.map((turn) => ({
    id: turn.id,
    author: turn.author,
    state: turn.state === 'submitted' ? 'pending' : turn.state,
    body: turn.body,
    proposal: turn.proposal
      ? {
          id: turn.proposal.id,
          state: turn.proposal.state,
          changes: [
            ...Object.entries(turn.proposal.changes.set).map(
              ([path, field]) => ({
                label: labels.get(path) ?? path,
                value:
                  field.state === 'known'
                    ? display(field.value)
                    : 'Not known yet',
              }),
            ),
            ...turn.proposal.changes.clear.map((path) => ({
              label: labels.get(path) ?? path,
              value: 'Remove this answer',
            })),
          ],
        }
      : null,
  }));
}

/**
 * Launch Studio's guided setup. Each launch section is a conversation with
 * the platform assistant; its suggestions reach the brief only when the
 * person adds them. The section's form on the launch overview remains the
 * way to answer when the assistant is unavailable.
 */
export function LaunchStudioPage() {
  const {
    organizationId = '',
    operationId = '',
    siteId = '',
    launchId = '',
  } = useParams();
  const { scopeKey } = useSession();
  const target = { organizationId, operationId, siteId, launchId };
  return (
    <LaunchStudio
      key={`${scopeKey}:${JSON.stringify(target)}`}
      target={target}
    />
  );
}

function LaunchStudio({ target }: { target: Target }) {
  const { client, scopeKey } = useScopedSdk();
  const [search, setSearch] = useSearchParams();
  const headers = { 'x-becomuna-organization': target.organizationId };
  const key = JSON.stringify([scopeKey, 'launch-studio', target]);
  const params = { path: target };
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState<string>();
  const [deciding, setDeciding] = useState<string>();

  const studio = useSdkQuery(`${key}:sections`, async (signal) =>
    unwrap(
      await client.GET(`${launchPath}/studio`, { headers, params, signal }),
    ),
  );
  const workspace = useSdkQuery(`${key}:workspace`, async (signal) =>
    unwrap(
      await client.GET(`${launchPath}/workspace`, { headers, params, signal }),
    ),
  );
  const site = useSdkQuery(`${key}:site`, async (signal) =>
    unwrap(
      await client.GET(
        '/api/v1/organizations/{organizationId}/sites/{siteId}',
        {
          headers,
          signal,
          params: {
            path: {
              organizationId: target.organizationId,
              siteId: target.siteId,
            },
          },
        },
      ),
    ),
  );

  // Every section needs its private brief; opening is idempotent and also
  // adds sections introduced after this launch was first opened.
  const sectionCount = studio.data?.sections.length;
  const streamCount = workspace.data?.opened
    ? workspace.data.workstreams.length
    : 0;
  const needsOpening =
    sectionCount !== undefined &&
    workspace.data !== undefined &&
    streamCount < sectionCount;
  const opening = useSdkMutation<unknown>();
  const openingStarted = useRef(false);
  useEffect(() => {
    if (!needsOpening || openingStarted.current) return;
    openingStarted.current = true;
    void opening.execute(
      async () =>
        unwrap(
          await client.POST(`${launchPath}/workspace`, { headers, params }),
        ),
      { refresh: [workspace.refetch] },
    );
  });

  const sections = studio.data?.sections ?? [];
  const requested = search.get('section');
  const current =
    sections.find((item) => item.key === requested)?.key ??
    sections[0]?.key ??
    'site_identity';
  const ready = !needsOpening && sectionCount !== undefined;
  const conversation = useSdkQuery(
    `${key}:conversation:${current}:${ready ? 'open' : 'waiting'}`,
    async (signal) =>
      ready
        ? unwrap(
            await client.GET(conversationPath, {
              headers,
              signal,
              params: { path: { ...target, workstream: current } },
            }),
          )
        : undefined,
  );
  const send = useSdkMutation<Conversation>();
  const decide = useSdkMutation<unknown>();

  const view = conversation.data;
  const streams = new Map(
    (workspace.data?.workstreams ?? []).map((stream) => [stream.key, stream]),
  );
  const sectionRows: LaunchStudioSection[] = sections.map((section) => {
    const generation = streams.get(section.key)?.generation;
    const done =
      generation !== undefined &&
      generation.missing.length === 0 &&
      generation.unresolved.length === 0;
    return {
      id: section.key,
      title: section.title,
      status:
        section.key === current ? 'current' : done ? 'complete' : 'upcoming',
    };
  });
  const loading =
    opening.error != null
      ? {
          kind: 'error' as const,
          message: requestErrorMessage(
            opening.error,
            'Launch Studio could not be opened.',
          ),
        }
      : !ready
        ? queryView(
            studio.error != null ? studio : workspace,
            'Opening Launch Studio.',
          )
        : queryView(conversation, 'Loading the conversation.');
  const state =
    !ready && loading.kind === 'ready'
      ? { kind: 'loading' as const, message: 'Opening Launch Studio.' }
      : loading;
  const overviewHref = `/organizations/${target.organizationId}/operations/${target.operationId}/sites/${target.siteId}/launches/${target.launchId}`;
  const section = sections.find((item) => item.key === current);

  return (
    <LaunchStudioView
      frameId="main-content"
      siteName={site.data?.name ?? ''}
      sections={sectionRows}
      onSectionChange={(id) => {
        setDraft('');
        send.reset();
        decide.reset();
        setSearch({ section: id }, { replace: true });
      }}
      section={{
        title: section?.title ?? '',
        purpose: section?.purpose ?? '',
        opening: section?.opening ?? '',
      }}
      conversation={state}
      onRetry={() => {
        void studio.refetch();
        void workspace.refetch();
        void conversation.refetch();
      }}
      turns={view ? turns(view) : []}
      assistant={
        studio.data?.assistant.available === false ? 'unavailable' : 'available'
      }
      draft={draft}
      onDraftChange={setDraft}
      {...(sending !== undefined ? { sending } : {})}
      {...(send.error != null
        ? {
            sendError: requestErrorMessage(
              send.error,
              'Your message was not sent.',
            ),
          }
        : {})}
      onSend={() => {
        const body = draft.trim();
        if (!body) return;
        setDraft('');
        setSending(body);
        void send
          .execute(
            async (idempotencyKey) =>
              unwrap(
                await client.POST(`${conversationPath}/messages`, {
                  headers,
                  params: { path: { ...target, workstream: current } },
                  body: { body, idempotencyKey },
                }),
              ),
            {
              onAccepted: (result) => conversation.setData(result),
              refresh: [workspace.refetch],
            },
          )
          .then((result) => {
            if (!result) setDraft(body);
          })
          .finally(() => setSending(undefined));
      }}
      {...(deciding !== undefined ? { decidingProposalId: deciding } : {})}
      {...(decide.error != null
        ? {
            decisionError: requestErrorMessage(
              decide.error,
              'Your answer to the suggestion was not saved.',
            ),
          }
        : {})}
      onAcceptProposal={(id) => decideProposal(id, 'applied')}
      onDeclineProposal={(id) => decideProposal(id, 'rejected')}
      brief={view ? facts(view) : []}
      manualEntry={{
        label: 'Answer with the form instead',
        href: `${overviewHref}?section=${current}`,
      }}
      overview={{ label: 'Launch overview', href: overviewHref }}
    />
  );

  function decideProposal(id: string, decision: 'applied' | 'rejected') {
    if (!view) return;
    setDeciding(id);
    void decide
      .execute(
        async () =>
          unwrap(
            await client.POST(`${streamPath}/proposals/{proposalId}/decision`, {
              headers,
              params: {
                path: { ...target, workstream: current, proposalId: id },
              },
              body: { decision, expectedRevision: view.workstream.revision },
            }),
          ),
        { refresh: [conversation.refetch, workspace.refetch] },
      )
      .finally(() => setDeciding(undefined));
  }
}
