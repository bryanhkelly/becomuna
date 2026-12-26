import {
  LaunchApprovalsPage as LaunchApprovalsView,
  type LaunchApprovalDecisionDraft,
  type LaunchApprovalItem,
  type LaunchApprovalsFilter,
} from '@becomuna/brentwood/pages';
import { useState } from 'react';
import {
  choiceError,
  formErrors,
  requiredError,
  useAdministrationForm,
} from '../lib/administration-form.js';
import { unwrap } from '../lib/api.js';
import { queryView } from '../lib/page-state.js';
import { useSdkQuery } from '../lib/query.js';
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
    `${scopeKey}:launch-approvals:${filter}`,
    async (signal) =>
      unwrap(
        await client.GET('/api/v1/platform/launch-approvals', {
          signal,
          params: { query: { state: filter, limit: 200 } },
        }),
      ),
  );
  const items: LaunchApprovalItem[] = (list.data?.items ?? []).map((item) => ({
    ...launchApprovalStatus(item),
    applicationId: item.applicationId ?? '',
  }));
  const selected = items.find((item) => item.applicationId === selectedId);
  const decision = useAdministrationForm<LaunchApprovalDecisionDraft>({
    initial: { decision: '', note: '' },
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
              idempotencyKey,
            },
          },
        ),
      );
    },
    refresh: [list.refetch],
  });
  return (
    <LaunchApprovalsView
      frameId="main-content"
      available
      filter={filter}
      onFilterChange={(next) => {
        setFilter(next);
        setSelectedId(undefined);
      }}
      list={queryView(list, 'Loading launch requests.')}
      onRetry={() => void list.refetch()}
      items={items}
      {...(selectedId ? { selectedId } : {})}
      onSelect={(applicationId) => {
        setSelectedId(applicationId);
      }}
      {...(selectedId &&
      (selected?.state === 'pending' || decision.command.kind !== 'idle')
        ? { decision }
        : {})}
    />
  );
}
