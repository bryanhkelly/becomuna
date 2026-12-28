import {
  LaunchApprovalsPage as LaunchApprovalsView,
  type LaunchApprovalDecisionDraft,
  type LaunchApprovalItem,
  type LaunchApprovalsFilter,
  type LaunchApprovalWithdrawalDraft,
} from '@becomuna/brentwood/pages';
import { useState } from 'react';
import { iterateCollection } from '@becomuna/sdk';
import { LaunchApprovalDocuments } from '../components/launch-approval-documents.js';
import {
  choiceError,
  formErrors,
  requiredError,
  useAdministrationForm,
} from '../lib/administration-form.js';
import { unwrap } from '../lib/api.js';
import { queryView } from '../lib/page-state.js';
import {
  invalidateSdkResource,
  scopedResourceKey,
  useSdkQuery,
} from '../lib/query.js';
import { launchApprovalStatus } from '../lib/site-launch-approval.js';
import { useScopedSdk } from '../lib/use-scoped-sdk.js';

const decisions = [
  { value: 'approved', label: 'Approve' },
  { value: 'denied', label: 'Decline' },
];

/** Platform administrators review sites that asked for launch approval. */
export function LaunchApprovalsPage() {
  const { session, scopeKey } = useScopedSdk();
  if (!session?.workspace.capabilities.includes('approve_site_launch')) {
    return (
      <LaunchApprovalsView
        frameId="main-content"
        available={false}
        filter="pending"
        onFilterChange={() => undefined}
        list={{ kind: 'ready' }}
        items={[]}
        onSelect={() => undefined}
      />
    );
  }
  return <LaunchApprovalQueue key={scopeKey} />;
}

function LaunchApprovalQueue() {
  const { client, scopeKey } = useScopedSdk();
  const [filter, setFilter] = useState<LaunchApprovalsFilter>('pending');
  const [selectedId, setSelectedId] = useState<string>();
  const list = useSdkQuery(
    scopedResourceKey(scopeKey, 'launch-approvals', [filter]),
    (signal) =>
      iterateCollection(
        async (cursor) =>
          unwrap(
            await client.GET('/api/v1/platform/launch-approvals', {
              signal,
              params: {
                query: {
                  state: filter,
                  limit: 100,
                  ...(cursor ? { cursor } : {}),
                },
              },
            }),
          ),
        { signal },
      ),
  );
  const items: LaunchApprovalItem[] = (list.data?.items ?? []).map((item) => ({
    ...launchApprovalStatus(item),
    applicationId: item.applicationId ?? '',
  }));
  const selected = items.find((item) => item.applicationId === selectedId);
  // A renewal that waits is decided before the approval can be withdrawn.
  const mayWithdraw =
    selected &&
    selected.state !== 'pending' &&
    list.data?.items.some(
      (item) => item.applicationId === selectedId && item.inForce,
    );
  const decision = useAdministrationForm<LaunchApprovalDecisionDraft>({
    initial: { decision: '', note: '', validUntil: '' },
    // Choosing another request starts a fresh decision.
    draftKey: `${filter}:${selectedId ?? ''}`,
    accepted: 'Decision recorded.',
    validate: (draft) =>
      formErrors({
        decision: choiceError(draft.decision, decisions, true),
        note:
          draft.decision === 'denied'
            ? requiredError(draft.note.trim())
            : undefined,
        validUntil:
          draft.decision === 'approved' &&
          draft.validUntil &&
          !(Date.parse(draft.validUntil) > Date.now())
            ? 'Choose a day after today.'
            : undefined,
      }),
    submit: async (draft, idempotencyKey) => {
      if (!selectedId) throw new Error('Choose a request first.');
      if (draft.decision !== 'approved' && draft.decision !== 'denied') {
        throw new Error('Choose Approve or Decline.');
      }
      const note = draft.note.trim();
      return unwrap(
        await client.POST(
          '/api/v1/platform/launch-approvals/{applicationId}/decision',
          {
            params: { path: { applicationId: selectedId } },
            body: {
              decision: draft.decision,
              note: note === '' ? null : note,
              validUntil:
                (draft.decision === 'approved' && draft.validUntil) || null,
              idempotencyKey,
            },
          },
        ),
      );
    },
    refresh: [() => invalidateSdkResource(scopeKey, 'launch-approvals')],
  });
  const withdrawal = useAdministrationForm<LaunchApprovalWithdrawalDraft>({
    initial: { reason: '' },
    draftKey: `withdraw:${filter}:${selectedId ?? ''}`,
    accepted: 'Approval withdrawn.',
    validate: (draft) =>
      formErrors({ reason: requiredError(draft.reason.trim()) }),
    submit: async (draft, idempotencyKey) => {
      if (!selectedId) throw new Error('Choose a site first.');
      return unwrap(
        await client.POST(
          '/api/v1/platform/launch-approvals/{applicationId}/withdrawal',
          {
            params: { path: { applicationId: selectedId } },
            body: { reason: draft.reason.trim(), idempotencyKey },
          },
        ),
      );
    },
    refresh: [() => invalidateSdkResource(scopeKey, 'launch-approvals')],
  });
  const listState = queryView(list, 'Loading launch requests.');
  return (
    <LaunchApprovalsView
      frameId="main-content"
      available
      filter={filter}
      onFilterChange={(next) => {
        setFilter(next);
        setSelectedId(undefined);
      }}
      list={
        listState.kind === 'ready' &&
        !listState.retained &&
        list.data?.complete === false
          ? {
              kind: 'ready',
              retained: {
                kind: 'partial',
                detail:
                  'Only part of the queue could be loaded. More requests may exist.',
              },
            }
          : listState
      }
      onRetry={() => void list.refetch()}
      items={items}
      {...(selectedId ? { selectedId } : {})}
      onSelect={(applicationId) => {
        setSelectedId(applicationId);
      }}
      {...(selectedId && withdrawal.command.kind === 'accepted'
        ? // The site has left this list; its outcome stays shown.
          { decision: { ...decision, command: withdrawal.command } }
        : selectedId &&
            (selected?.state === 'pending' || decision.command.kind !== 'idle')
          ? { decision }
          : {})}
      {...(selected
        ? {
            documents: (
              <LaunchApprovalDocuments
                key={`documents:${selected.applicationId}`}
                applicationId={selected.applicationId}
              />
            ),
          }
        : {})}
      {...(mayWithdraw ? { withdrawal } : {})}
    />
  );
}
